using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace ItPassportGoServer
{
    public class QuestionItem
    {
        public string id { get; set; }
        public string category { get; set; }
        public string subcategory { get; set; }
        public string question { get; set; }
        public List<string> choices { get; set; }
        public int answer { get; set; }
        public string hint { get; set; }
        public string briefExplanation { get; set; }
        public string detailedExplanation { get; set; }
    }

    public class ExamSpec
    {
        public string Id;
        public string Name;
        public int SecondsPerQuestion;
        public int FullQuestionCount;
        public int PassRate;
        public string DataRelPath;
        public List<QuestionItem> Questions = new List<QuestionItem>();
    }

    public class PlayerState
    {
        public string id { get; set; }
        public string name { get; set; }
        public bool isHost { get; set; }
        public int score { get; set; }
        public int correctCount { get; set; }
        public int wrongCount { get; set; }
        public int timeoutCount { get; set; }
        public int streak { get; set; }
        public long totalTimeMs { get; set; }
        public bool lockedThisQuestion { get; set; }
        public bool skipNextQuestion { get; set; }
        public bool penalizedThisQuestion { get; set; }
        public int lastChoice { get; set; }
        public bool connected { get; set; }
        public DateTime lastSeenUtc { get; set; }
    }

    public class SseClient
    {
        public string PlayerId { get; set; }
        public TcpClient Client { get; set; }
        public NetworkStream Stream { get; set; }
        public readonly object WriteLock = new object();
    }

    public class GameRoom
    {
        public string Code { get; set; }
        public string Status { get; set; }
        public string ExamId { get; set; }
        public string CourseMode { get; set; } // "quick" (10) or "full"
        public int CourseSize { get; set; }
        public int QuestionDurationSec { get; set; }
        public int PassRate { get; set; }
        public List<QuestionItem> Questions { get; set; }
        public int CurrentIndex { get; set; }
        public DateTime QuestionStartUtc { get; set; }
        public DateTime IntermissionEndUtc { get; set; }
        public DateTime CreatedUtc { get; set; }
        public bool HintShown { get; set; }
        public int HintTriggerSec { get; set; }
        public string LastOutcomeType { get; set; }
        public string LastWinnerId { get; set; }
        public string LastWinnerName { get; set; }
        public int LastWinnerPoints { get; set; }
        public int LastAnswerIndex { get; set; }
        public string LastRoast { get; set; }
        public string LastBriefExplanation { get; set; }
        public int LastQuestionIndex { get; set; }
        public List<PlayerState> Players { get; set; }
        public List<SseClient> SseClients { get; set; }
        public readonly object SyncRoot = new object();
        public long Version { get; set; }
        public HashSet<string> NextReadyPlayers { get; set; }

        public GameRoom()
        {
            Players = new List<PlayerState>();
            SseClients = new List<SseClient>();
            Questions = new List<QuestionItem>();
            NextReadyPlayers = new HashSet<string>();
            Status = "lobby";
            ExamId = "it_passport";
            CourseMode = "quick";
            CourseSize = 10;
            QuestionDurationSec = 72;
            PassRate = 60;
            CreatedUtc = DateTime.UtcNow;
        }
    }

    class HttpReq
    {
        public string Method;
        public string Path;
        public Dictionary<string, string> Query = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        public Dictionary<string, string> Headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        public string Body = "";
    }

    class Program
    {
        private static readonly object RoomsLock = new object();
        private static readonly Dictionary<string, GameRoom> Rooms = new Dictionary<string, GameRoom>();
        private static readonly Dictionary<string, ExamSpec> Exams = new Dictionary<string, ExamSpec>();
        private static string PublicRoot = "";
        private static readonly Random Rng = new Random();
        private static Timer TickTimer;

        private static readonly string[] WinnerRoasts = new string[]
        {
            "ちっ、お前が一番乗りかよ。まぐれじゃないだろうな？",
            "ほう、今の反応は悪くない。……ただし調子に乗ると次の駅で脱線するぞ！",
            "おっと最速通過！他の運転士は居眠りでもしてんのか？",
            "正解！……だが、本番の試験官はこんなに優しく待ってくれないぞ。",
            "さすがだな。だが他の連中が遅すぎて車掌の俺が眠くなってきたぜ。"
        };

        private static readonly string[] ConductorAssistPenaltyRoasts = new string[]
        {
            "全員お手付きとは情けない！無免許の俺が代わりにブレーキ踏んでやったぞ！",
            "おいおい運転士が全員戦線離脱か！？仕方ねぇ、車掌アシストで通過だ！",
            "なんだこのポンコツ車両は！全員ミスのせいで俺が運転する羽目になったじゃねぇか！",
            "全員お手付き！……あんたら、ちゃんと勉強してから乗車したんだろうな？"
        };

        private static readonly string[] ConductorAssistTimeoutRoasts = new string[]
        {
            "制限時間経過！全員フリーズしてんじゃねぇ！俺が代わりに答えといたぞ、感謝しろ！",
            "タイムオーバー！考えすぎて終電逃すぞ！無免許アシスト1回カウントだからな！",
            "おい、試験本番なら今ので1問落としてるぞ！ほら、次行くぞ次！",
            "時間切れだ！車掌がハンドル握っちまったじゃねぇか、逮捕されたくなかったら急げ！"
        };

        private static readonly string[] ConductorAllSkipRoasts = new string[]
        {
            "全員『お手付き1回休み』で操縦席が空っぽだ！俺が自動運転で通過してやるよ！",
            "まさかの全員謹慎中！車掌アシストで強行突破だ、しっかりつかまれ！"
        };

        static void Main(string[] args)
        {
            int port = 3000;
            string exeDir = AppDomain.CurrentDomain.BaseDirectory;
            string candidate1 = Path.GetFullPath(Path.Combine(exeDir, "..\\public"));
            string candidate2 = Path.GetFullPath(Path.Combine(Directory.GetCurrentDirectory(), "public"));
            string candidate3 = Path.GetFullPath(Path.Combine(Directory.GetCurrentDirectory(), "..\\public"));

            if (Directory.Exists(candidate1)) PublicRoot = candidate1;
            else if (Directory.Exists(candidate2)) PublicRoot = candidate2;
            else if (Directory.Exists(candidate3)) PublicRoot = candidate3;
            else PublicRoot = candidate1;

            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--port" && i + 1 < args.Length)
                {
                    int parsed;
                    if (int.TryParse(args[i + 1], out parsed)) port = parsed;
                }
                else if (args[i] == "--public" && i + 1 < args.Length)
                {
                    PublicRoot = Path.GetFullPath(args[i + 1]);
                }
            }

            InitExams();

            TcpListener listener = StartTcpListener(port);
            if (listener == null)
            {
                Console.Error.WriteLine("Failed to start TCP listener on port " + port);
                Environment.Exit(1);
                return;
            }

            TickTimer = new Timer(OnTick, null, 250, 250);

            Console.WriteLine("==============================================");
            Console.WriteLine(" Shikaku Train de GO! Multi-Exam Server Running");
            Console.WriteLine(" Public Root: " + PublicRoot);
            foreach (ExamSpec ex in Exams.Values)
            {
                Console.WriteLine("  - " + ex.Id + ": " + ex.Questions.Count + " Qs (" + ex.SecondsPerQuestion + "s/Q, " + ex.FullQuestionCount + " full, " + ex.PassRate + "% pass)");
            }
            Console.WriteLine(" Open in browser: http://localhost:" + port + "/");
            Console.WriteLine("==============================================");

            while (true)
            {
                try
                {
                    TcpClient client = listener.AcceptTcpClient();
                    ThreadPool.QueueUserWorkItem(delegate { HandleTcpClient(client); });
                }
                catch (Exception ex)
                {
                    Console.Error.WriteLine("Accept error: " + ex.Message);
                }
            }
        }

        private static void InitExams()
        {
            RegisterExam("it_passport", "ITパスポート試験", 72, 100, 60, "data\\questions.js");
            RegisterExam("kanken_pre2", "日本漢字能力検定 準2級", 30, 120, 70, "data\\questions_kanken_pre2.js");
            RegisterExam("otsu4", "危険物取扱者 乙種第4類", 205, 35, 60, "data\\questions_otsu4.js");
            RegisterExam("denki1", "第一種電気工事士（学科）", 168, 50, 60, "data\\questions_denki1.js");
            RegisterExam("denki2", "第二種電気工事士（学科）", 144, 50, 60, "data\\questions_denki2.js");
        }

        private static void RegisterExam(string id, string name, int secPerQ, int fullCount, int passRate, string relPath)
        {
            ExamSpec spec = new ExamSpec {
                Id = id,
                Name = name,
                SecondsPerQuestion = secPerQ,
                FullQuestionCount = fullCount,
                PassRate = passRate,
                DataRelPath = relPath
            };
            spec.Questions = LoadQuestionsFromFile(Path.Combine(PublicRoot, relPath));
            Exams[id] = spec;
        }

        private static List<QuestionItem> LoadQuestionsFromFile(string qPath)
        {
            if (!File.Exists(qPath))
            {
                Console.Error.WriteLine("Question file not found: " + qPath);
                return new List<QuestionItem>();
            }
            string raw = File.ReadAllText(qPath, Encoding.UTF8).Trim();
            int idx = raw.IndexOf('[');
            int lastIdx = raw.LastIndexOf(']');
            if (idx >= 0 && lastIdx > idx)
            {
                string json = raw.Substring(idx, lastIdx - idx + 1);
                JavaScriptSerializer ser = new JavaScriptSerializer();
                ser.MaxJsonLength = int.MaxValue;
                return ser.Deserialize<List<QuestionItem>>(json) ?? new List<QuestionItem>();
            }
            return new List<QuestionItem>();
        }

        private static ExamSpec GetExamSpec(string examId)
        {
            ExamSpec spec;
            if (!string.IsNullOrEmpty(examId) && Exams.TryGetValue(examId, out spec))
            {
                return spec;
            }
            return Exams["it_passport"];
        }

        private static TcpListener StartTcpListener(int port)
        {
            IPAddress[] addrs = new IPAddress[] { IPAddress.Any, IPAddress.Loopback };
            foreach (IPAddress addr in addrs)
            {
                TcpListener l = new TcpListener(addr, port);
                try
                {
                    l.Start();
                    Console.WriteLine("Listening on: " + addr + ":" + port);
                    return l;
                }
                catch
                {
                    try { l.Stop(); } catch { }
                }
            }
            return null;
        }

        private static HttpReq ReadHttpRequest(NetworkStream stream)
        {
            MemoryStream headerBuf = new MemoryStream();
            int matchState = 0;
            while (headerBuf.Length < 65536)
            {
                int b = stream.ReadByte();
                if (b < 0) return null;
                headerBuf.WriteByte((byte)b);
                if (b == '\r' && (matchState == 0 || matchState == 2)) matchState++;
                else if (b == '\n' && (matchState == 1 || matchState == 3)) matchState++;
                else if (b == '\r') matchState = 1;
                else matchState = 0;

                if (matchState == 4) break;
            }

            string headerText = Encoding.ASCII.GetString(headerBuf.ToArray());
            string[] lines = headerText.Split(new string[] { "\r\n" }, StringSplitOptions.None);
            if (lines.Length == 0 || string.IsNullOrWhiteSpace(lines[0])) return null;

            string[] reqParts = lines[0].Split(' ');
            if (reqParts.Length < 2) return null;

            HttpReq req = new HttpReq();
            req.Method = reqParts[0].ToUpperInvariant();

            string rawUrl = reqParts[1];
            int qPos = rawUrl.IndexOf('?');
            if (qPos >= 0)
            {
                req.Path = Uri.UnescapeDataString(rawUrl.Substring(0, qPos));
                string qs = rawUrl.Substring(qPos + 1);
                foreach (string pair in qs.Split('&'))
                {
                    if (string.IsNullOrEmpty(pair)) continue;
                    int eq = pair.IndexOf('=');
                    if (eq >= 0)
                    {
                        string k = Uri.UnescapeDataString(pair.Substring(0, eq));
                        string v = Uri.UnescapeDataString(pair.Substring(eq + 1));
                        req.Query[k] = v;
                    }
                    else
                    {
                        req.Query[Uri.UnescapeDataString(pair)] = "";
                    }
                }
            }
            else
            {
                req.Path = Uri.UnescapeDataString(rawUrl);
            }

            for (int i = 1; i < lines.Length; i++)
            {
                string line = lines[i];
                if (string.IsNullOrEmpty(line)) break;
                int colon = line.IndexOf(':');
                if (colon > 0)
                {
                    string hName = line.Substring(0, colon).Trim();
                    string hVal = line.Substring(colon + 1).Trim();
                    req.Headers[hName] = hVal;
                }
            }

            int contentLength = 0;
            string clVal;
            if (req.Headers.TryGetValue("Content-Length", out clVal))
            {
                int.TryParse(clVal, out contentLength);
            }

            if (contentLength > 0 && contentLength < 4 * 1024 * 1024)
            {
                byte[] bodyBytes = new byte[contentLength];
                int readTotal = 0;
                while (readTotal < contentLength)
                {
                    int n = stream.Read(bodyBytes, readTotal, contentLength - readTotal);
                    if (n <= 0) break;
                    readTotal += n;
                }
                req.Body = Encoding.UTF8.GetString(bodyBytes, 0, readTotal);
            }

            return req;
        }

        private static void HandleTcpClient(TcpClient client)
        {
            bool keepOpen = false;
            NetworkStream stream = null;
            try
            {
                client.ReceiveTimeout = 30000;
                stream = client.GetStream();
                HttpReq req = ReadHttpRequest(stream);
                if (req == null)
                {
                    client.Close();
                    return;
                }

                if (req.Method == "OPTIONS")
                {
                    SendResponse(stream, 204, "No Content", "text/plain", new byte[0]);
                    return;
                }

                string path = req.Path;

                if (path == "/api/health" && req.Method == "GET")
                {
                    Dictionary<string, object> counts = new Dictionary<string, object>();
                    foreach (ExamSpec ex in Exams.Values)
                    {
                        counts[ex.Id] = ex.Questions.Count;
                    }
                    WriteJson(stream, 200, new Dictionary<string, object> {
                        { "ok", true },
                        { "questions", Exams["it_passport"].Questions.Count },
                        { "exams", counts },
                        { "serverTimeUtc", DateTime.UtcNow.ToString("o") }
                    });
                    return;
                }

                if (path == "/api/rooms" && req.Method == "GET")
                {
                    HandleListRooms(stream);
                    return;
                }

                if (path == "/api/rooms" && req.Method == "POST")
                {
                    HandleCreateRoom(req, stream);
                    return;
                }

                if (path.StartsWith("/api/rooms/"))
                {
                    string sub = path.Substring("/api/rooms/".Length);
                    string[] parts = sub.Split(new char[] { '/' }, StringSplitOptions.RemoveEmptyEntries);
                    if (parts.Length >= 1)
                    {
                        string code = parts[0].ToUpperInvariant();
                        if (parts.Length == 1 && req.Method == "GET")
                        {
                            HandleGetRoom(req, stream, code);
                            return;
                        }
                        if (parts.Length == 2)
                        {
                            string action = parts[1];
                            if (action == "join" && req.Method == "POST") { HandleJoinRoom(req, stream, code); return; }
                            if (action == "settings" && req.Method == "POST") { HandleSettings(req, stream, code); return; }
                            if (action == "start" && req.Method == "POST") { HandleStartRoom(req, stream, code); return; }
                            if (action == "answer" && req.Method == "POST") { HandleAnswer(req, stream, code); return; }
                            if (action == "next" && req.Method == "POST") { HandleNextReady(req, stream, code); return; }
                            if (action == "rematch" && req.Method == "POST") { HandleRematch(req, stream, code); return; }
                            if (action == "events" && req.Method == "GET")
                            {
                                keepOpen = true;
                                HandleSse(req, client, stream, code);
                                return;
                            }
                        }
                    }
                    WriteJson(stream, 404, new Dictionary<string, object> { { "error", "Not found" } });
                    return;
                }

                ServeStaticFile(path, stream);
            }
            catch (Exception ex)
            {
                if (stream != null && !keepOpen)
                {
                    try { WriteJson(stream, 500, new Dictionary<string, object> { { "error", ex.Message } }); } catch { }
                }
            }
            finally
            {
                if (!keepOpen)
                {
                    try { client.Close(); } catch { }
                }
            }
        }

        private static void HandleListRooms(NetworkStream stream)
        {
            List<object> list = new List<object>();
            lock (RoomsLock)
            {
                foreach (GameRoom r in Rooms.Values)
                {
                    lock (r.SyncRoot)
                    {
                        if (r.Status == "lobby" && r.Players.Count > 0)
                        {
                            ExamSpec spec = GetExamSpec(r.ExamId);
                            list.Add(new Dictionary<string, object> {
                                { "code", r.Code },
                                { "examId", r.ExamId },
                                { "examName", spec.Name },
                                { "courseMode", r.CourseMode },
                                { "courseSize", r.CourseSize },
                                { "playerCount", r.Players.Count },
                                { "hostName", r.Players[0].name }
                            });
                        }
                    }
                }
            }
            WriteJson(stream, 200, new Dictionary<string, object> { { "rooms", list } });
        }

        private static void HandleCreateRoom(HttpReq req, NetworkStream stream)
        {
            Dictionary<string, object> body = ParseJsonBody(req.Body);
            string playerName = GetString(body, "playerName", "運転士");
            if (playerName.Length > 16) playerName = playerName.Substring(0, 16);

            string examId = GetString(body, "examId", "it_passport");
            ExamSpec spec = GetExamSpec(examId);

            string courseMode = GetString(body, "courseMode", "");
            if (string.IsNullOrEmpty(courseMode))
            {
                int legacySize = GetInt(body, "courseSize", 10);
                courseMode = (legacySize > 10) ? "full" : "quick";
            }
            courseMode = (courseMode == "full") ? "full" : "quick";

            string code = GenerateRoomCode();
            string playerId = Guid.NewGuid().ToString("N").Substring(0, 12);

            GameRoom room = new GameRoom();
            room.Code = code;
            room.ExamId = spec.Id;
            room.CourseMode = courseMode;
            room.CourseSize = (courseMode == "full") ? spec.FullQuestionCount : 10;
            room.QuestionDurationSec = spec.SecondsPerQuestion;
            room.PassRate = spec.PassRate;
            room.Version = 1;
            room.Players.Add(new PlayerState {
                id = playerId,
                name = playerName,
                isHost = true,
                lastChoice = -1,
                connected = true,
                lastSeenUtc = DateTime.UtcNow
            });

            lock (RoomsLock)
            {
                Rooms[code] = room;
            }

            Dictionary<string, object> payload;
            lock (room.SyncRoot)
            {
                payload = BuildRoomPayload(room, playerId);
            }
            WriteJson(stream, 200, new Dictionary<string, object> {
                { "roomCode", code },
                { "playerId", playerId },
                { "state", payload }
            });
        }

        private static void HandleJoinRoom(HttpReq req, NetworkStream stream, string code)
        {
            GameRoom room = FindRoom(code);
            if (room == null)
            {
                WriteJson(stream, 404, new Dictionary<string, object> { { "error", "指定された路線コードが見つかりません。" } });
                return;
            }

            Dictionary<string, object> body = ParseJsonBody(req.Body);
            string playerName = GetString(body, "playerName", "新人運転士");
            if (playerName.Length > 16) playerName = playerName.Substring(0, 16);

            string playerId = Guid.NewGuid().ToString("N").Substring(0, 12);
            Dictionary<string, object> payload;

            lock (room.SyncRoot)
            {
                if (room.Status != "lobby")
                {
                    WriteJson(stream, 400, new Dictionary<string, object> { { "error", "この列車はすでに発車しています！" } });
                    return;
                }
                if (room.Players.Count >= 6)
                {
                    WriteJson(stream, 400, new Dictionary<string, object> { { "error", "運転室は満員（最大6名）です！" } });
                    return;
                }

                string uniqueName = playerName;
                int suffix = 2;
                while (room.Players.Any(p => p.name == uniqueName))
                {
                    uniqueName = playerName + "(" + suffix + ")";
                    suffix++;
                }

                room.Players.Add(new PlayerState {
                    id = playerId,
                    name = uniqueName,
                    isHost = false,
                    lastChoice = -1,
                    connected = true,
                    lastSeenUtc = DateTime.UtcNow
                });
                room.Version++;
                payload = BuildRoomPayload(room, playerId);
                BroadcastRoom(room);
            }

            WriteJson(stream, 200, new Dictionary<string, object> {
                { "roomCode", code },
                { "playerId", playerId },
                { "state", payload }
            });
        }

        private static void HandleGetRoom(HttpReq req, NetworkStream stream, string code)
        {
            GameRoom room = FindRoom(code);
            if (room == null)
            {
                WriteJson(stream, 404, new Dictionary<string, object> { { "error", "ルームが見つかりません。" } });
                return;
            }
            string playerId = "";
            req.Query.TryGetValue("playerId", out playerId);
            playerId = playerId ?? "";
            lock (room.SyncRoot)
            {
                PlayerState ps = room.Players.FirstOrDefault(p => p.id == playerId);
                if (ps != null) ps.lastSeenUtc = DateTime.UtcNow;
                WriteJson(stream, 200, BuildRoomPayload(room, playerId));
            }
        }

        private static void HandleSettings(HttpReq req, NetworkStream stream, string code)
        {
            GameRoom room = FindRoom(code);
            if (room == null) { WriteJson(stream, 404, new Dictionary<string, object> { { "error", "Room not found" } }); return; }
            Dictionary<string, object> body = ParseJsonBody(req.Body);
            string playerId = GetString(body, "playerId", "");
            string examId = GetString(body, "examId", room.ExamId);
            string courseMode = GetString(body, "courseMode", "");
            if (string.IsNullOrEmpty(courseMode))
            {
                int legacySize = GetInt(body, "courseSize", room.CourseSize);
                courseMode = (legacySize > 10) ? "full" : "quick";
            }

            lock (room.SyncRoot)
            {
                PlayerState ps = room.Players.FirstOrDefault(p => p.id == playerId);
                if (ps == null || !ps.isHost)
                {
                    WriteJson(stream, 403, new Dictionary<string, object> { { "error", "コース変更はホスト運転士のみ可能です。" } });
                    return;
                }
                if (room.Status != "lobby")
                {
                    WriteJson(stream, 400, new Dictionary<string, object> { { "error", "運転中は変更できません。" } });
                    return;
                }
                ExamSpec spec = GetExamSpec(examId);
                room.ExamId = spec.Id;
                room.CourseMode = (courseMode == "full") ? "full" : "quick";
                room.CourseSize = (room.CourseMode == "full") ? spec.FullQuestionCount : 10;
                room.QuestionDurationSec = spec.SecondsPerQuestion;
                room.PassRate = spec.PassRate;
                room.Version++;
                BroadcastRoom(room);
                WriteJson(stream, 200, BuildRoomPayload(room, playerId));
            }
        }

        private static void HandleStartRoom(HttpReq req, NetworkStream stream, string code)
        {
            GameRoom room = FindRoom(code);
            if (room == null) { WriteJson(stream, 404, new Dictionary<string, object> { { "error", "Room not found" } }); return; }
            Dictionary<string, object> body = ParseJsonBody(req.Body);
            string playerId = GetString(body, "playerId", "");

            lock (room.SyncRoot)
            {
                PlayerState ps = room.Players.FirstOrDefault(p => p.id == playerId);
                if (ps == null || !ps.isHost)
                {
                    WriteJson(stream, 403, new Dictionary<string, object> { { "error", "発車指令はホスト運転士のみ可能です。" } });
                    return;
                }
                StartMatchLocked(room);
                BroadcastRoom(room);
                WriteJson(stream, 200, BuildRoomPayload(room, playerId));
            }
        }

        private static void HandleRematch(HttpReq req, NetworkStream stream, string code)
        {
            GameRoom room = FindRoom(code);
            if (room == null) { WriteJson(stream, 404, new Dictionary<string, object> { { "error", "Room not found" } }); return; }
            Dictionary<string, object> body = ParseJsonBody(req.Body);
            string playerId = GetString(body, "playerId", "");

            lock (room.SyncRoot)
            {
                PlayerState ps = room.Players.FirstOrDefault(p => p.id == playerId);
                if (ps == null || !ps.isHost)
                {
                    WriteJson(stream, 403, new Dictionary<string, object> { { "error", "再出発はホスト運転士のみ可能です。" } });
                    return;
                }
                room.Status = "lobby";
                room.Questions.Clear();
                room.CurrentIndex = 0;
                foreach (PlayerState p in room.Players)
                {
                    p.score = 0;
                    p.correctCount = 0;
                    p.wrongCount = 0;
                    p.timeoutCount = 0;
                    p.streak = 0;
                    p.totalTimeMs = 0;
                    p.lockedThisQuestion = false;
                    p.skipNextQuestion = false;
                    p.penalizedThisQuestion = false;
                    p.lastChoice = -1;
                }
                room.Version++;
                BroadcastRoom(room);
                WriteJson(stream, 200, BuildRoomPayload(room, playerId));
            }
        }

        private static void StartMatchLocked(GameRoom room)
        {
            ExamSpec spec = GetExamSpec(room.ExamId);
            int targetCount = room.CourseSize;
            List<QuestionItem> picked = new List<QuestionItem>();
            if (spec.Questions.Count > 0)
            {
                while (picked.Count < targetCount)
                {
                    List<QuestionItem> round = new List<QuestionItem>(spec.Questions);
                    ShuffleList(round);
                    foreach (QuestionItem q in round)
                    {
                        picked.Add(q);
                        if (picked.Count >= targetCount) break;
                    }
                }
            }

            room.Questions = picked;
            room.CurrentIndex = 0;
            foreach (PlayerState p in room.Players)
            {
                p.score = 0;
                p.correctCount = 0;
                p.wrongCount = 0;
                p.timeoutCount = 0;
                p.streak = 0;
                p.totalTimeMs = 0;
                p.lockedThisQuestion = false;
                p.skipNextQuestion = false;
                p.penalizedThisQuestion = false;
                p.lastChoice = -1;
            }
            BeginQuestionLocked(room);
        }

        private static void BeginQuestionLocked(GameRoom room)
        {
            room.Status = "playing";
            room.QuestionStartUtc = DateTime.UtcNow;
            room.NextReadyPlayers.Clear();

            int dur = room.QuestionDurationSec;
            bool showHint = Rng.NextDouble() < 0.45;
            room.HintShown = false;
            int minDelay = Math.Max(5, (int)(dur * 0.22));
            int maxDelay = Math.Max(minDelay + 3, (int)(dur * 0.55));
            room.HintTriggerSec = showHint ? Rng.Next(minDelay, maxDelay) : 99999;

            int eligibleCount = 0;
            foreach (PlayerState p in room.Players)
            {
                p.penalizedThisQuestion = false;
                p.lastChoice = -1;
                if (p.skipNextQuestion)
                {
                    p.lockedThisQuestion = true;
                    p.skipNextQuestion = false;
                }
                else
                {
                    p.lockedThisQuestion = false;
                    eligibleCount++;
                }
            }

            if (eligibleCount == 0 && room.Players.Count > 0)
            {
                QuestionItem q = room.Questions[room.CurrentIndex];
                room.Status = "intermission";
                room.IntermissionEndUtc = DateTime.UtcNow.AddSeconds(3.5);
                room.LastOutcomeType = "all_skip";
                room.LastWinnerId = "";
                room.LastWinnerName = "";
                room.LastWinnerPoints = 0;
                room.LastAnswerIndex = q.answer;
                room.LastBriefExplanation = q.briefExplanation;
                room.LastQuestionIndex = room.CurrentIndex;
                room.LastRoast = ConductorAllSkipRoasts[Rng.Next(ConductorAllSkipRoasts.Length)];
            }

            room.Version++;
        }

        private static void HandleAnswer(HttpReq req, NetworkStream stream, string code)
        {
            GameRoom room = FindRoom(code);
            if (room == null) { WriteJson(stream, 404, new Dictionary<string, object> { { "error", "Room not found" } }); return; }

            Dictionary<string, object> body = ParseJsonBody(req.Body);
            string playerId = GetString(body, "playerId", "");
            int choiceIndex = GetInt(body, "choiceIndex", -1);

            lock (room.SyncRoot)
            {
                if (room.Status != "playing")
                {
                    WriteJson(stream, 400, new Dictionary<string, object> { { "error", "現在は回答受付時間外です。" } });
                    return;
                }
                PlayerState ps = room.Players.FirstOrDefault(p => p.id == playerId);
                if (ps == null)
                {
                    WriteJson(stream, 404, new Dictionary<string, object> { { "error", "プレイヤーが見つかりません。" } });
                    return;
                }
                if (ps.lockedThisQuestion)
                {
                    WriteJson(stream, 400, new Dictionary<string, object> { { "error", "お手付き1回休み中です！" } });
                    return;
                }
                if (ps.penalizedThisQuestion)
                {
                    WriteJson(stream, 400, new Dictionary<string, object> { { "error", "この問題ではすでにお手付きしています！" } });
                    return;
                }

                QuestionItem q = room.Questions[room.CurrentIndex];
                long maxMs = (long)room.QuestionDurationSec * 1000L;
                long elapsedMs = (long)(DateTime.UtcNow - room.QuestionStartUtc).TotalMilliseconds;
                if (elapsedMs < 0) elapsedMs = 0;
                if (elapsedMs > maxMs) elapsedMs = maxMs;

                ps.lastChoice = choiceIndex;
                ps.lastSeenUtc = DateTime.UtcNow;

                bool isCorrect = (choiceIndex == q.answer);
                if (isCorrect)
                {
                    double remainingRatio = Math.Max(0.0, 1.0 - (elapsedMs / (double)maxMs));
                    int speedBonus = (int)Math.Round(remainingRatio * 140.0);
                    int streakBonus = ps.streak * 15;
                    int points = 100 + speedBonus + streakBonus;

                    ps.score += points;
                    ps.correctCount++;
                    ps.streak++;
                    ps.totalTimeMs += elapsedMs;

                    room.Status = "intermission";
                    room.IntermissionEndUtc = DateTime.UtcNow.AddSeconds(5.0);
                    room.LastOutcomeType = "player_correct";
                    room.LastWinnerId = ps.id;
                    room.LastWinnerName = ps.name;
                    room.LastWinnerPoints = points;
                    room.LastAnswerIndex = q.answer;
                    room.LastBriefExplanation = q.briefExplanation;
                    room.LastQuestionIndex = room.CurrentIndex;
                    room.LastRoast = ps.name + "が正解（+" + points + "pt）！ " + WinnerRoasts[Rng.Next(WinnerRoasts.Length)];
                    room.Version++;
                    BroadcastRoom(room);

                    WriteJson(stream, 200, new Dictionary<string, object> {
                        { "correct", true },
                        { "points", points },
                        { "elapsedMs", elapsedMs },
                        { "state", BuildRoomPayload(room, playerId) }
                    });
                    return;
                }
                else
                {
                    ps.wrongCount++;
                    ps.streak = 0;
                    ps.totalTimeMs += elapsedMs;
                    ps.penalizedThisQuestion = true;
                    ps.skipNextQuestion = true;

                    bool anyEligibleLeft = room.Players.Any(p => !p.lockedThisQuestion && !p.penalizedThisQuestion);
                    if (!anyEligibleLeft)
                    {
                        room.Status = "intermission";
                        room.IntermissionEndUtc = DateTime.UtcNow.AddSeconds(5.5);
                        room.LastOutcomeType = "all_penalty";
                        room.LastWinnerId = "";
                        room.LastWinnerName = "";
                        room.LastWinnerPoints = 0;
                        room.LastAnswerIndex = q.answer;
                        room.LastBriefExplanation = q.briefExplanation;
                        room.LastQuestionIndex = room.CurrentIndex;
                        room.LastRoast = ConductorAssistPenaltyRoasts[Rng.Next(ConductorAssistPenaltyRoasts.Length)];
                    }

                    room.Version++;
                    BroadcastRoom(room);

                    WriteJson(stream, 200, new Dictionary<string, object> {
                        { "correct", false },
                        { "elapsedMs", elapsedMs },
                        { "correctAnswerIndex", q.answer },
                        { "state", BuildRoomPayload(room, playerId) }
                    });
                    return;
                }
            }
        }

        private static void HandleNextReady(HttpReq req, NetworkStream stream, string code)
        {
            GameRoom room = FindRoom(code);
            if (room == null) { WriteJson(stream, 404, new Dictionary<string, object> { { "error", "Room not found" } }); return; }
            Dictionary<string, object> body = ParseJsonBody(req.Body);
            string playerId = GetString(body, "playerId", "");

            lock (room.SyncRoot)
            {
                if (room.Status == "intermission")
                {
                    room.NextReadyPlayers.Add(playerId);
                    if (room.NextReadyPlayers.Count >= room.Players.Count)
                    {
                        AdvanceAfterIntermissionLocked(room);
                    }
                    else
                    {
                        room.Version++;
                    }
                    BroadcastRoom(room);
                }
                WriteJson(stream, 200, BuildRoomPayload(room, playerId));
            }
        }

        private static void AdvanceAfterIntermissionLocked(GameRoom room)
        {
            if (room.CurrentIndex + 1 >= room.Questions.Count)
            {
                room.Status = "finished";
                room.Version++;
            }
            else
            {
                room.CurrentIndex++;
                BeginQuestionLocked(room);
            }
        }

        private static void OnTick(object state)
        {
            List<GameRoom> snapshot;
            lock (RoomsLock)
            {
                snapshot = Rooms.Values.ToList();
            }

            DateTime now = DateTime.UtcNow;
            foreach (GameRoom room in snapshot)
            {
                lock (room.SyncRoot)
                {
                    bool changed = false;
                    if (room.Status == "playing")
                    {
                        double elapsed = (now - room.QuestionStartUtc).TotalSeconds;
                        if (!room.HintShown && elapsed >= room.HintTriggerSec && room.HintTriggerSec < room.QuestionDurationSec)
                        {
                            room.HintShown = true;
                            room.Version++;
                            changed = true;
                        }
                        if (elapsed >= (double)room.QuestionDurationSec)
                        {
                            QuestionItem q = room.Questions[room.CurrentIndex];
                            long maxMs = (long)room.QuestionDurationSec * 1000L;
                            foreach (PlayerState p in room.Players)
                            {
                                if (!p.lockedThisQuestion && !p.penalizedThisQuestion)
                                {
                                    p.timeoutCount++;
                                    p.streak = 0;
                                    p.totalTimeMs += maxMs;
                                }
                            }
                            room.Status = "intermission";
                            room.IntermissionEndUtc = now.AddSeconds(5.5);
                            room.LastOutcomeType = "timeout";
                            room.LastWinnerId = "";
                            room.LastWinnerName = "";
                            room.LastWinnerPoints = 0;
                            room.LastAnswerIndex = q.answer;
                            room.LastBriefExplanation = q.briefExplanation;
                            room.LastQuestionIndex = room.CurrentIndex;
                            room.LastRoast = ConductorAssistTimeoutRoasts[Rng.Next(ConductorAssistTimeoutRoasts.Length)];
                            room.Version++;
                            changed = true;
                        }
                    }
                    else if (room.Status == "intermission")
                    {
                        if (now >= room.IntermissionEndUtc)
                        {
                            AdvanceAfterIntermissionLocked(room);
                            changed = true;
                        }
                    }

                    if (changed)
                    {
                        BroadcastRoom(room);
                    }
                }
            }
        }

        private static void HandleSse(HttpReq req, TcpClient tcpClient, NetworkStream stream, string code)
        {
            GameRoom room = FindRoom(code);
            if (room == null)
            {
                SendResponse(stream, 404, "Not Found", "text/plain", Encoding.UTF8.GetBytes("Room not found"));
                try { tcpClient.Close(); } catch { }
                return;
            }
            string playerId = "";
            req.Query.TryGetValue("playerId", out playerId);
            playerId = playerId ?? "";

            string sseHeaders =
                "HTTP/1.1 200 OK\r\n" +
                "Content-Type: text/event-stream; charset=utf-8\r\n" +
                "Cache-Control: no-cache\r\n" +
                "Connection: keep-alive\r\n" +
                "Access-Control-Allow-Origin: *\r\n\r\n";
            byte[] headerBytes = Encoding.ASCII.GetBytes(sseHeaders);
            stream.Write(headerBytes, 0, headerBytes.Length);
            stream.Flush();

            SseClient client = new SseClient {
                PlayerId = playerId,
                Client = tcpClient,
                Stream = stream
            };

            string initialJson;
            lock (room.SyncRoot)
            {
                room.SseClients.Add(client);
                JavaScriptSerializer ser = new JavaScriptSerializer();
                initialJson = ser.Serialize(BuildRoomPayload(room, playerId));
            }

            if (!WriteSseEvent(client, "state", initialJson))
            {
                lock (room.SyncRoot) { room.SseClients.Remove(client); }
                try { tcpClient.Close(); } catch { }
                return;
            }

            while (true)
            {
                Thread.Sleep(15000);
                if (!WriteSseComment(client, "ping"))
                {
                    lock (room.SyncRoot) { room.SseClients.Remove(client); }
                    try { tcpClient.Close(); } catch { }
                    break;
                }
            }
        }

        private static void BroadcastRoom(GameRoom room)
        {
            JavaScriptSerializer ser = new JavaScriptSerializer();
            List<SseClient> dead = new List<SseClient>();
            foreach (SseClient c in room.SseClients)
            {
                string json = ser.Serialize(BuildRoomPayload(room, c.PlayerId));
                if (!WriteSseEvent(c, "state", json))
                {
                    dead.Add(c);
                }
            }
            foreach (SseClient d in dead)
            {
                room.SseClients.Remove(d);
                try { d.Client.Close(); } catch { }
            }
        }

        private static bool WriteSseEvent(SseClient client, string eventName, string jsonData)
        {
            try
            {
                byte[] bytes = Encoding.UTF8.GetBytes("event: " + eventName + "\ndata: " + jsonData + "\n\n");
                lock (client.WriteLock)
                {
                    client.Stream.Write(bytes, 0, bytes.Length);
                    client.Stream.Flush();
                }
                return true;
            }
            catch
            {
                return false;
            }
        }

        private static bool WriteSseComment(SseClient client, string comment)
        {
            try
            {
                byte[] bytes = Encoding.UTF8.GetBytes(": " + comment + "\n\n");
                lock (client.WriteLock)
                {
                    client.Stream.Write(bytes, 0, bytes.Length);
                    client.Stream.Flush();
                }
                return true;
            }
            catch
            {
                return false;
            }
        }

        private static Dictionary<string, object> BuildRoomPayload(GameRoom room, string viewerId)
        {
            ExamSpec spec = GetExamSpec(room.ExamId);
            DateTime now = DateTime.UtcNow;
            double remainingSec = (double)room.QuestionDurationSec;
            if (room.Status == "playing")
            {
                remainingSec = Math.Max(0.0, (double)room.QuestionDurationSec - (now - room.QuestionStartUtc).TotalSeconds);
            }
            else if (room.Status == "intermission")
            {
                remainingSec = Math.Max(0.0, (room.IntermissionEndUtc - now).TotalSeconds);
            }

            object currentQObj = null;
            if (room.Questions.Count > 0 && room.CurrentIndex < room.Questions.Count && (room.Status == "playing" || room.Status == "intermission"))
            {
                QuestionItem q = room.Questions[room.CurrentIndex];
                Dictionary<string, object> qd = new Dictionary<string, object> {
                    { "id", q.id },
                    { "category", q.category },
                    { "subcategory", q.subcategory },
                    { "question", q.question },
                    { "choices", q.choices },
                    { "detailedExplanation", q.detailedExplanation }
                };
                if (room.HintShown || room.Status == "intermission")
                {
                    qd["hint"] = q.hint;
                }
                if (room.Status == "intermission")
                {
                    qd["answer"] = q.answer;
                    qd["briefExplanation"] = q.briefExplanation;
                }
                currentQObj = qd;
            }

            List<object> playersList = new List<object>();
            List<PlayerState> sorted = room.Players
                .OrderByDescending(p => p.score)
                .ThenByDescending(p => p.correctCount)
                .ThenBy(p => p.totalTimeMs)
                .ToList();

            foreach (PlayerState p in room.Players)
            {
                double acc = room.Questions.Count > 0 ? Math.Round((double)p.correctCount / room.Questions.Count * 100.0, 1) : 0.0;
                playersList.Add(new Dictionary<string, object> {
                    { "id", p.id },
                    { "name", p.name },
                    { "isHost", p.isHost },
                    { "score", p.score },
                    { "correctCount", p.correctCount },
                    { "wrongCount", p.wrongCount },
                    { "timeoutCount", p.timeoutCount },
                    { "streak", p.streak },
                    { "totalTimeMs", p.totalTimeMs },
                    { "lockedThisQuestion", p.lockedThisQuestion },
                    { "skipNextQuestion", p.skipNextQuestion },
                    { "penalizedThisQuestion", p.penalizedThisQuestion },
                    { "lastChoice", p.lastChoice },
                    { "accuracy", acc },
                    { "arrested", acc < (double)room.PassRate },
                    { "isSelf", p.id == viewerId }
                });
            }

            List<object> standingsList = new List<object>();
            for (int i = 0; i < sorted.Count; i++)
            {
                PlayerState p = sorted[i];
                double acc = room.Questions.Count > 0 ? Math.Round((double)p.correctCount / room.Questions.Count * 100.0, 1) : 0.0;
                standingsList.Add(new Dictionary<string, object> {
                    { "rank", i + 1 },
                    { "id", p.id },
                    { "name", p.name },
                    { "score", p.score },
                    { "correctCount", p.correctCount },
                    { "wrongCount", p.wrongCount },
                    { "timeoutCount", p.timeoutCount },
                    { "totalTimeMs", p.totalTimeMs },
                    { "accuracy", acc },
                    { "arrested", acc < (double)room.PassRate },
                    { "isSelf", p.id == viewerId }
                });
            }

            Dictionary<string, object> result = new Dictionary<string, object> {
                { "code", room.Code },
                { "status", room.Status },
                { "examId", room.ExamId },
                { "examName", spec.Name },
                { "courseMode", room.CourseMode },
                { "courseSize", room.CourseSize },
                { "fullQuestionCount", spec.FullQuestionCount },
                { "questionDurationSec", room.QuestionDurationSec },
                { "passRate", room.PassRate },
                { "totalQuestions", room.Questions.Count },
                { "currentIndex", room.CurrentIndex },
                { "remainingSec", Math.Round(remainingSec, 2) },
                { "hintShown", room.HintShown },
                { "version", room.Version },
                { "question", currentQObj },
                { "players", playersList },
                { "standings", standingsList },
                { "nextReadyCount", room.NextReadyPlayers.Count }
            };

            if (room.Status == "intermission" || room.Status == "finished")
            {
                result["lastOutcome"] = new Dictionary<string, object> {
                    { "type", room.LastOutcomeType ?? "" },
                    { "winnerId", room.LastWinnerId ?? "" },
                    { "winnerName", room.LastWinnerName ?? "" },
                    { "winnerPoints", room.LastWinnerPoints },
                    { "answerIndex", room.LastAnswerIndex },
                    { "roast", room.LastRoast ?? "" },
                    { "briefExplanation", room.LastBriefExplanation ?? "" },
                    { "questionIndex", room.LastQuestionIndex }
                };
            }

            return result;
        }

        private static GameRoom FindRoom(string code)
        {
            lock (RoomsLock)
            {
                GameRoom room;
                Rooms.TryGetValue(code, out room);
                return room;
            }
        }

        private static string GenerateRoomCode()
        {
            const string chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
            lock (RoomsLock)
            {
                while (true)
                {
                    char[] buf = new char[5];
                    for (int i = 0; i < buf.Length; i++)
                    {
                        buf[i] = chars[Rng.Next(chars.Length)];
                    }
                    string code = new string(buf);
                    if (!Rooms.ContainsKey(code)) return code;
                }
            }
        }

        private static void ShuffleList<T>(List<T> list)
        {
            for (int i = list.Count - 1; i > 0; i--)
            {
                int j = Rng.Next(i + 1);
                T tmp = list[i];
                list[i] = list[j];
                list[j] = tmp;
            }
        }

        private static void ServeStaticFile(string urlPath, NetworkStream stream)
        {
            if (urlPath == "/") urlPath = "/index.html";
            string rel = urlPath.TrimStart('/').Replace('/', '\\');
            if (rel.Contains(".."))
            {
                SendResponse(stream, 403, "Forbidden", "text/plain", Encoding.UTF8.GetBytes("Forbidden"));
                return;
            }

            string filePath = Path.Combine(PublicRoot, rel);
            if (!File.Exists(filePath))
            {
                SendResponse(stream, 404, "Not Found", "text/plain", Encoding.UTF8.GetBytes("404 Not Found"));
                return;
            }

            byte[] data = File.ReadAllBytes(filePath);
            SendResponse(stream, 200, "OK", GetMimeType(filePath), data);
        }

        private static string GetMimeType(string filePath)
        {
            string ext = Path.GetExtension(filePath).ToLowerInvariant();
            switch (ext)
            {
                case ".html": return "text/html; charset=utf-8";
                case ".css": return "text/css; charset=utf-8";
                case ".js": return "application/javascript; charset=utf-8";
                case ".json": return "application/json; charset=utf-8";
                case ".svg": return "image/svg+xml";
                case ".png": return "image/png";
                case ".ico": return "image/x-icon";
                default: return "application/octet-stream";
            }
        }

        private static Dictionary<string, object> ParseJsonBody(string body)
        {
            if (string.IsNullOrWhiteSpace(body)) return new Dictionary<string, object>();
            JavaScriptSerializer ser = new JavaScriptSerializer();
            return ser.Deserialize<Dictionary<string, object>>(body) ?? new Dictionary<string, object>();
        }

        private static string GetString(Dictionary<string, object> dict, string key, string fallback)
        {
            object val;
            if (dict != null && dict.TryGetValue(key, out val) && val != null)
            {
                string s = val.ToString().Trim();
                if (!string.IsNullOrEmpty(s)) return s;
            }
            return fallback;
        }

        private static int GetInt(Dictionary<string, object> dict, string key, int fallback)
        {
            object val;
            if (dict != null && dict.TryGetValue(key, out val) && val != null)
            {
                int i;
                if (int.TryParse(val.ToString(), out i)) return i;
            }
            return fallback;
        }

        private static void WriteJson(NetworkStream stream, int statusCode, object obj)
        {
            JavaScriptSerializer ser = new JavaScriptSerializer();
            string json = ser.Serialize(obj);
            byte[] data = Encoding.UTF8.GetBytes(json);
            string reason = statusCode == 200 ? "OK" : (statusCode == 400 ? "Bad Request" : (statusCode == 403 ? "Forbidden" : (statusCode == 404 ? "Not Found" : "Error")));
            SendResponse(stream, statusCode, reason, "application/json; charset=utf-8", data);
        }

        private static void SendResponse(NetworkStream stream, int statusCode, string reason, string contentType, byte[] body)
        {
            string headers =
                "HTTP/1.1 " + statusCode + " " + reason + "\r\n" +
                "Content-Type: " + contentType + "\r\n" +
                "Content-Length: " + body.Length + "\r\n" +
                "Connection: close\r\n" +
                "Access-Control-Allow-Origin: *\r\n" +
                "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n" +
                "Access-Control-Allow-Headers: Content-Type\r\n\r\n";
            byte[] headerBytes = Encoding.ASCII.GetBytes(headers);
            stream.Write(headerBytes, 0, headerBytes.Length);
            if (body.Length > 0)
            {
                stream.Write(body, 0, body.Length);
            }
            stream.Flush();
        }
    }
}
