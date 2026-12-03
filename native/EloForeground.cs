// ============================================================================
// Diz ao Electron quando a janela da frente é um jogo em tela cheia: é aí que
// a sobreposição aparece. Não existe API do Electron para olhar janelas de
// outros programas, então isto fala direto com o user32.dll.
//
//   elo-foreground.exe --parent <pid do Electron>
//
// A cada 0,7 s: a janela da frente cobre o monitor inteiro? Escreve uma linha
// de JSON no stdout só quando muda. Encerra sozinho se o Electron morrer.
// ============================================================================

using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace Elo
{
    public static class Foreground
    {
        [StructLayout(LayoutKind.Sequential)]
        public struct RECT { public int L, T, R, B; }

        [StructLayout(LayoutKind.Sequential)]
        public struct MONITORINFO { public int cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags; }

        [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
        [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
        [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFO info);
        [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
        [DllImport("user32.dll")] static extern IntPtr GetShellWindow();
        [DllImport("user32.dll")] static extern IntPtr GetDesktopWindow();

        static string Probe()
        {
            IntPtr h = GetForegroundWindow();
            if (h == IntPtr.Zero) return "{\"fs\":false}";
            uint pid;
            GetWindowThreadProcessId(h, out pid);
            var cls = new StringBuilder(256);
            GetClassName(h, cls, 256);
            string c = cls.ToString();
            // Área de trabalho e barra de tarefas também "cobrem a tela": não contam.
            bool shell = h == GetShellWindow() || h == GetDesktopWindow() || c == "Progman" || c == "WorkerW" || c == "Shell_TrayWnd";
            RECT r;
            GetWindowRect(h, out r);
            var mi = new MONITORINFO();
            mi.cbSize = Marshal.SizeOf(mi);
            GetMonitorInfo(MonitorFromWindow(h, 2), ref mi);
            RECT m = mi.rcMonitor;
            bool fs = !shell && r.L <= m.L && r.T <= m.T && r.R >= m.R && r.B >= m.B;
            return "{\"fs\":" + (fs ? "true" : "false") + ",\"pid\":" + pid + ",\"x\":" + m.L + ",\"y\":" + m.T
                + ",\"w\":" + (m.R - m.L) + ",\"h\":" + (m.B - m.T) + "}";
        }

        static bool Alive(int pid)
        {
            try
            {
                using (var p = Process.GetProcessById(pid)) return !p.HasExited;
            }
            catch (ArgumentException)
            {
                return false;
            }
            catch
            {
                return true; // existe, mas não deu para olhar
            }
        }

        public static int Main(string[] args)
        {
            int parent = 0;
            for (int i = 0; i + 1 < args.Length; i++)
                if (args[i] == "--parent") int.TryParse(args[i + 1], out parent);
            if (parent <= 0) return 2;

            string last = "";
            while (Alive(parent))
            {
                string now = Probe();
                if (now != last)
                {
                    try
                    {
                        Console.Out.WriteLine(now);
                        Console.Out.Flush();
                    }
                    catch
                    {
                        return 0; // ninguém mais está lendo
                    }
                    last = now;
                }
                Thread.Sleep(700);
            }
            return 0;
        }
    }
}
