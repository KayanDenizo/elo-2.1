// ============================================================================
// Pede ao Windows para transmitir SEM a moldura amarela em volta da janela
// ou da tela capturada (Windows 11). O Chromium já pede "sem moldura" ao
// começar a captura, mas o Windows só obedece a quem tem a autorização
// "Borderless" — é ela que este programinha pede, uma vez, e sai.
//
//   elo-capture-access.exe   → escreve {"ok":true,"status":"Allowed"} e sai
//
// Na versão da Microsoft Store ele roda com a identidade do pacote (que declara
// graphicsCaptureWithoutBorder), e a autorização vale para a Sintonia inteira.
// No Windows 10, ou se a pessoa negar, a moldura continua: nada quebra.
// ============================================================================

using System;
using System.Threading;
using Windows.Foundation;
using Windows.Foundation.Metadata;
using Windows.Graphics.Capture;
using Windows.Security.Authorization.AppCapabilityAccess;

namespace Elo
{
    public static class CaptureAccess
    {
        static void Say(bool ok, string key, string value)
        {
            Console.WriteLine("{\"ok\":" + (ok ? "true" : "false") + ",\"" + key + "\":\"" + value + "\"}");
        }

        public static int Main(string[] args)
        {
            try
            {
                if (!ApiInformation.IsTypePresent("Windows.Graphics.Capture.GraphicsCaptureAccess"))
                {
                    Say(false, "reason", "unsupported");
                    return 0;
                }
                IAsyncOperation<AppCapabilityAccessStatus> op = GraphicsCaptureAccess.RequestAccessAsync(GraphicsCaptureAccessKind.Borderless);
                // Sem await (C# do .NET Framework): espera o Windows responder.
                DateTime limit = DateTime.UtcNow.AddSeconds(60);
                while (op.Status == AsyncStatus.Started && DateTime.UtcNow < limit) Thread.Sleep(50);
                if (op.Status != AsyncStatus.Completed)
                {
                    Say(false, "reason", op.Status.ToString());
                    return 0;
                }
                Say(true, "status", op.GetResults().ToString());
            }
            catch (Exception e)
            {
                Say(false, "reason", e.GetType().Name);
            }
            return 0;
        }
    }
}
