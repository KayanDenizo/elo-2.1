// ============================================================================
// EloAudioCapture — captura o som de UM processo (ou de todos menos um).
//
// Por que existe: o "loopback" do Chromium/Electron grava TUDO que sai na
// placa de som — inclusive as vozes da chamada que o próprio Elo está
// tocando. Quem assiste a transmissão escuta a própria voz voltando.
//
// O Windows 10 2004+ tem uma API de loopback por processo
// (AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK). É ela que o Discord e o
// OBS usam. Dois modos:
//   include  → só o som do processo-alvo e dos filhos dele (ex.: o jogo)
//   exclude  → todo o som do PC, MENOS o processo-alvo (ex.: o próprio Elo)
//
// Alvo: --pid, --hwnd (dono da janela) ou --process-name (ex.: Spotify.exe —
// pega o processo raiz daquele programa; o modo include já leva os filhos).
//
// Saída: PCM float32 intercalado no stdout. Mensagens de status em JSON,
// uma por linha, no stderr. Fecha sozinho quando o stdin fecha (o Elo
// morreu ou parou a transmissão).
//
// Compilado com o csc.exe que já vem no Windows (.NET Framework 4):
//   node scripts/build-audio-helper.mjs
// ============================================================================

using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;

namespace Elo
{
    [ComImport, Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioClient
    {
        [PreserveSig] int Initialize(int shareMode, uint streamFlags, long hnsBufferDuration, long hnsPeriodicity, IntPtr pFormat, IntPtr audioSessionGuid);
        [PreserveSig] int GetBufferSize(out uint numBufferFrames);
        [PreserveSig] int GetStreamLatency(out long latency);
        [PreserveSig] int GetCurrentPadding(out uint padding);
        [PreserveSig] int IsFormatSupported(int shareMode, IntPtr pFormat, out IntPtr closest);
        [PreserveSig] int GetMixFormat(out IntPtr format);
        [PreserveSig] int GetDevicePeriod(out long defaultPeriod, out long minimumPeriod);
        [PreserveSig] int Start();
        [PreserveSig] int Stop();
        [PreserveSig] int Reset();
        [PreserveSig] int SetEventHandle(IntPtr eventHandle);
        [PreserveSig] int GetService([In] ref Guid riid, [MarshalAs(UnmanagedType.IUnknown)] out object service);
    }

    [ComImport, Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioCaptureClient
    {
        [PreserveSig] int GetBuffer(out IntPtr data, out uint numFrames, out uint flags, out ulong devicePosition, out ulong qpcPosition);
        [PreserveSig] int ReleaseBuffer(uint numFrames);
        [PreserveSig] int GetNextPacketSize(out uint numFrames);
    }

    [ComImport, Guid("72A22D78-CDE4-431D-B8CC-843A71199B6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IActivateAudioInterfaceAsyncOperation
    {
        [PreserveSig] int GetActivateResult(out int activateResult, [MarshalAs(UnmanagedType.IUnknown)] out object activatedInterface);
    }

    [ComImport, Guid("41D949AB-9862-444A-80F6-C261334DA5EB"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IActivateAudioInterfaceCompletionHandler
    {
        [PreserveSig] int ActivateCompleted(IActivateAudioInterfaceAsyncOperation operation);
    }

    // A ativação exige um handler "ágil" (chamável de qualquer thread).
    [ComImport, Guid("94ea2b94-e9cc-49e0-c0ff-ee64ca8f5b90"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAgileObject { }

    [ClassInterface(ClassInterfaceType.None), ComVisible(true)]
    sealed class ActivationHandler : IActivateAudioInterfaceCompletionHandler, IAgileObject
    {
        public readonly ManualResetEvent Done = new ManualResetEvent(false);
        public int Result = -1;
        public object Client;

        public int ActivateCompleted(IActivateAudioInterfaceAsyncOperation operation)
        {
            int hr;
            object iface;
            int call = operation.GetActivateResult(out hr, out iface);
            Result = call < 0 ? call : hr;
            Client = iface;
            Done.Set();
            return 0;
        }
    }

    static class Native
    {
        [DllImport("Mmdevapi.dll", ExactSpelling = true)]
        public static extern int ActivateAudioInterfaceAsync(
            [MarshalAs(UnmanagedType.LPWStr)] string deviceInterfacePath,
            [In] ref Guid riid,
            IntPtr activationParams,
            IActivateAudioInterfaceCompletionHandler completionHandler,
            out IActivateAudioInterfaceAsyncOperation activationOperation);

        [DllImport("user32.dll")]
        public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern IntPtr CreateEventW(IntPtr attributes, bool manualReset, bool initialState, IntPtr name);

        [DllImport("kernel32.dll")]
        public static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);

        public const uint TH32CS_SNAPPROCESS = 0x2;

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        public struct PROCESSENTRY32W
        {
            public uint dwSize;
            public uint cntUsage;
            public uint th32ProcessID;
            public IntPtr th32DefaultHeapID;
            public uint th32ModuleID;
            public uint cntThreads;
            public uint th32ParentProcessID;
            public int pcPriClassBase;
            public uint dwFlags;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string szExeFile;
        }

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint processId);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
        public static extern bool Process32FirstW(IntPtr snapshot, ref PROCESSENTRY32W entry);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
        public static extern bool Process32NextW(IntPtr snapshot, ref PROCESSENTRY32W entry);

        [DllImport("kernel32.dll")]
        public static extern bool CloseHandle(IntPtr handle);
    }

    public static class Program
    {
        const string VirtualProcessLoopback = "VAD\\Process_Loopback";
        static readonly Guid IID_IAudioClient = new Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2");
        static readonly Guid IID_IAudioCaptureClient = new Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317");

        const uint STREAMFLAGS_LOOPBACK = 0x00020000;
        const uint STREAMFLAGS_EVENTCALLBACK = 0x00040000;
        const uint STREAMFLAGS_SRC_DEFAULT_QUALITY = 0x08000000;
        const uint STREAMFLAGS_AUTOCONVERTPCM = 0x80000000;
        const uint BUFFERFLAGS_SILENT = 0x2;

        static readonly object StderrLock = new object();

        static void Status(string json)
        {
            lock (StderrLock)
            {
                Console.Error.WriteLine(json);
                Console.Error.Flush();
            }
        }

        static string Hex(int hr) { return "0x" + hr.ToString("X8"); }

        /// Processo raiz de um programa pelo nome do .exe (o que não é filho de
        /// outro processo com o mesmo nome). 0 = não está aberto.
        static uint RootProcessByName(string exe)
        {
            IntPtr snap = Native.CreateToolhelp32Snapshot(Native.TH32CS_SNAPPROCESS, 0);
            if (snap == IntPtr.Zero || snap == new IntPtr(-1)) return 0;
            var pids = new System.Collections.Generic.Dictionary<uint, uint>(); // pid -> pai
            try
            {
                var e = new Native.PROCESSENTRY32W();
                e.dwSize = (uint)Marshal.SizeOf(typeof(Native.PROCESSENTRY32W));
                for (bool ok = Native.Process32FirstW(snap, ref e); ok; ok = Native.Process32NextW(snap, ref e))
                {
                    if (string.Equals(e.szExeFile, exe, StringComparison.OrdinalIgnoreCase))
                        pids[e.th32ProcessID] = e.th32ParentProcessID;
                }
            }
            finally
            {
                Native.CloseHandle(snap);
            }
            foreach (var kv in pids)
                if (!pids.ContainsKey(kv.Value)) return kv.Key;
            return 0;
        }

        [MTAThread]
        public static int Main(string[] args)
        {
            uint pid = 0;
            long hwnd = 0;
            string processName = null;
            bool include = true;
            int rate = 48000;
            const int channels = 2;

            for (int i = 0; i < args.Length; i++)
            {
                string a = args[i];
                string next = i + 1 < args.Length ? args[i + 1] : null;
                if (a == "--pid" && next != null) { pid = uint.Parse(next); i++; }
                else if (a == "--hwnd" && next != null) { hwnd = long.Parse(next); i++; }
                else if (a == "--process-name" && next != null) { processName = next; i++; }
                else if (a == "--mode" && next != null) { include = next != "exclude"; i++; }
                else if (a == "--rate" && next != null) { rate = int.Parse(next); i++; }
            }

            if (hwnd != 0)
            {
                uint owner;
                Native.GetWindowThreadProcessId(new IntPtr(hwnd), out owner);
                pid = owner;
            }
            if (processName != null)
            {
                pid = RootProcessByName(processName);
                if (pid == 0)
                {
                    Status("{\"type\":\"error\",\"reason\":\"not-running\"}");
                    return 2;
                }
            }
            if (pid == 0)
            {
                Status("{\"type\":\"error\",\"reason\":\"no-target\"}");
                return 2;
            }

            // Fecha quando o processo pai (Elo) fecha o stdin.
            var watchdog = new Thread(() =>
            {
                try
                {
                    var stdin = Console.OpenStandardInput();
                    var scratch = new byte[64];
                    while (stdin.Read(scratch, 0, scratch.Length) > 0) { }
                }
                catch { }
                Environment.Exit(0);
            });
            watchdog.IsBackground = true;
            watchdog.Start();

            // AUDIOCLIENT_ACTIVATION_PARAMS { type=PROCESS_LOOPBACK, pid, mode }
            IntPtr activation = Marshal.AllocHGlobal(12);
            Marshal.WriteInt32(activation, 0, 1);
            Marshal.WriteInt32(activation, 4, (int)pid);
            Marshal.WriteInt32(activation, 8, include ? 0 : 1);

            // PROPVARIANT { vt = VT_BLOB, blob = { cbSize, pBlobData } }
            IntPtr variant = Marshal.AllocHGlobal(32);
            for (int i = 0; i < 32; i += 4) Marshal.WriteInt32(variant, i, 0);
            Marshal.WriteInt16(variant, 0, 65);
            Marshal.WriteInt32(variant, 8, 12);
            Marshal.WriteIntPtr(variant, 8 + IntPtr.Size, activation);

            var handler = new ActivationHandler();
            IActivateAudioInterfaceAsyncOperation op;
            Guid iid = IID_IAudioClient;
            int hr = Native.ActivateAudioInterfaceAsync(VirtualProcessLoopback, ref iid, variant, handler, out op);
            if (hr < 0)
            {
                Status("{\"type\":\"error\",\"reason\":\"activate\",\"hr\":\"" + Hex(hr) + "\"}");
                return 3;
            }
            if (!handler.Done.WaitOne(5000) || handler.Result < 0 || handler.Client == null)
            {
                Status("{\"type\":\"error\",\"reason\":\"activate-result\",\"hr\":\"" + Hex(handler.Result) + "\"}");
                return 3;
            }

            var client = (IAudioClient)handler.Client;

            // Primeiro tenta float32 (qualidade total); se o driver recusar, PCM 16 bits.
            string format = "f32";
            int bytesPerSample = 4;
            hr = InitializeClient(client, rate, channels, 3, 32);
            if (hr < 0)
            {
                format = "s16";
                bytesPerSample = 2;
                hr = InitializeClient(client, rate, channels, 1, 16);
            }
            if (hr < 0)
            {
                Status("{\"type\":\"error\",\"reason\":\"initialize\",\"hr\":\"" + Hex(hr) + "\"}");
                return 4;
            }

            IntPtr evt = Native.CreateEventW(IntPtr.Zero, false, false, IntPtr.Zero);
            client.SetEventHandle(evt);

            object svc;
            Guid capIid = IID_IAudioCaptureClient;
            hr = client.GetService(ref capIid, out svc);
            if (hr < 0 || svc == null)
            {
                Status("{\"type\":\"error\",\"reason\":\"service\",\"hr\":\"" + Hex(hr) + "\"}");
                return 5;
            }
            var capture = (IAudioCaptureClient)svc;

            hr = client.Start();
            if (hr < 0)
            {
                Status("{\"type\":\"error\",\"reason\":\"start\",\"hr\":\"" + Hex(hr) + "\"}");
                return 6;
            }

            Status("{\"type\":\"ready\",\"pid\":" + pid + ",\"mode\":\"" + (include ? "include" : "exclude") +
                   "\",\"rate\":" + rate + ",\"channels\":" + channels + ",\"format\":\"" + format + "\"}");

            Stream stdout = Console.OpenStandardOutput();
            int frameBytes = channels * bytesPerSample;
            byte[] chunk = new byte[frameBytes * rate]; // 1 s de folga

            try
            {
                while (true)
                {
                    // O evento chega a cada ~10 ms; o timeout cobre drivers que não sinalizam.
                    Native.WaitForSingleObject(evt, 40);

                    uint packet;
                    while (capture.GetNextPacketSize(out packet) >= 0 && packet > 0)
                    {
                        IntPtr data;
                        uint frames, flags;
                        ulong devPos, qpcPos;
                        if (capture.GetBuffer(out data, out frames, out flags, out devPos, out qpcPos) < 0) break;

                        int bytes = (int)frames * frameBytes;
                        if (bytes > chunk.Length) chunk = new byte[bytes];
                        if ((flags & BUFFERFLAGS_SILENT) != 0) Array.Clear(chunk, 0, bytes);
                        else Marshal.Copy(data, chunk, 0, bytes);

                        capture.ReleaseBuffer(frames);
                        stdout.Write(chunk, 0, bytes);
                    }
                    stdout.Flush();
                }
            }
            catch (IOException)
            {
                // stdout fechado: o Elo parou de ler. Fim normal.
            }
            finally
            {
                try { client.Stop(); } catch { }
            }
            return 0;
        }

        static int InitializeClient(IAudioClient client, int rate, int channels, short tag, short bits)
        {
            // WAVEFORMATEX
            IntPtr fmt = Marshal.AllocHGlobal(18);
            short blockAlign = (short)(channels * bits / 8);
            Marshal.WriteInt16(fmt, 0, tag);
            Marshal.WriteInt16(fmt, 2, (short)channels);
            Marshal.WriteInt32(fmt, 4, rate);
            Marshal.WriteInt32(fmt, 8, rate * blockAlign);
            Marshal.WriteInt16(fmt, 12, blockAlign);
            Marshal.WriteInt16(fmt, 14, bits);
            Marshal.WriteInt16(fmt, 16, 0);

            uint flags = STREAMFLAGS_LOOPBACK | STREAMFLAGS_EVENTCALLBACK |
                         STREAMFLAGS_AUTOCONVERTPCM | STREAMFLAGS_SRC_DEFAULT_QUALITY;
            // 100 ms de buffer no Windows; a latência real vem de quão rápido lemos (~10 ms).
            return client.Initialize(0, flags, 1000000, 0, fmt, IntPtr.Zero);
        }
    }
}
