using System.Runtime.InteropServices.JavaScript;
using System.Runtime.Versioning;
using Aspose.Imaging.Foss;

namespace Imaging.Wasm;

[SupportedOSPlatform("browser")]
public static partial class BrowserProbe
{
    public static void Main() { }

    [JSExport]
    public static string DetectFormat(byte[] bytes) => ImageProbe.DetectFormat(bytes).ToString();

    [JSExport]
    public static string[] FormatNames() => System.Enum.GetNames<ImageFormat>();

    [JSExport]
    public static int[] Probe(byte[] bytes)
    {
        var info = ImageProbe.Probe(bytes);
        return [(int)info.Format, info.Width ?? -1, info.Height ?? -1, info.BitDepth ?? -1, info.FrameCount ?? -1];
    }
}
