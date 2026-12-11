using System.Runtime.InteropServices.JavaScript;
using System.Runtime.Versioning;
using System.Threading.Tasks;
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
        => Pack(ImageProbe.Probe(bytes));

    [JSExport]
    public static int[] ProbeView(JSObject view, double length)
    {
        using (view)
        using (var stream = new BrowserRangeStream(view, checked((long)length)))
            return Pack(ImageProbe.Probe(stream));
    }

    [JSExport]
    public static async Task<JSObject> ProbeBlob(JSObject source, double length)
    {
        using (source)
        using (var stream = new BrowserRangeStream(source, checked((long)length)))
            return UnpackInfo(Pack(await ImageProbe.ProbeAsync(stream)));
    }

    [JSImport("unpackInfo", "imaging.blob")]
    private static partial JSObject UnpackInfo(int[] fields);

    private static int[] Pack(ImageInfo info)
    {
        return [(int)info.Format, info.Width ?? -1, info.Height ?? -1, info.BitDepth ?? -1, info.FrameCount ?? -1];
    }
}
