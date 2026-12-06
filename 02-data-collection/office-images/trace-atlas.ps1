Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Text;

public static class ObjectPattern {
    public static void Slice(string atlas, string destination, string outlines, string[] names, double lowerSplit, double rowSplit) {
        using (var sheet = new Bitmap(atlas)) {
            for (int i = 0; i < names.Length; i++) {
                int x = i % 2, y = i / 2;
                int split = (int)Math.Round(sheet.Width * (y == 0 ? .5 : lowerSplit));
                int left = x == 0 ? 0 : split, right = x == 0 ? split : sheet.Width;
                int rowSplitY = (int)Math.Round(sheet.Height * rowSplit);
                int top = y == 0 ? 0 : rowSplitY, bottom = y == 0 ? rowSplitY : sheet.Height;
                int minX = right, maxX = left, minY = bottom, maxY = top;
                for (int row = top; row < bottom; row++) for (int col = left; col < right; col++) {
                    if (sheet.GetPixel(col, row).A < 120) continue;
                    minX = Math.Min(minX, col); maxX = Math.Max(maxX, col);
                    minY = Math.Min(minY, row); maxY = Math.Max(maxY, row);
                }
                if (maxX - minX < 40 || maxY - minY < 40) throw new Exception("Missing object " + names[i]);
                int width = maxX - minX + 9, height = maxY - minY + 9;
                using (var cutout = new Bitmap(width, height, PixelFormat.Format32bppArgb)) {
                    for (int row = 0; row < height; row++) for (int col = 0; col < width; col++) {
                        int px = minX + col - 4, py = minY + row - 4;
                        if (px < left || px >= right || py < top || py >= bottom) continue;
                        Color rgba = sheet.GetPixel(px, py);
                        if (rgba.A > 10) cutout.SetPixel(col, row, rgba);
                    }
                    cutout.Save(Path.Combine(destination, names[i] + ".png"), ImageFormat.Png);
                    Trace(cutout, Path.Combine(outlines, names[i] + ".svg"));
                    Console.WriteLine("{0} {1}x{2}", names[i], width, height);
                }
            }
        }
    }

    private static double Luma(Color c) {
        return .23 * c.R + .61 * c.G + .16 * c.B;
    }

    private static void Mark(Dictionary<int, StringBuilder> paths, Color c, double x1, double y1, double x2, double y2) {
        int key = (c.R / 12) << 16 | (c.G / 12) << 8 | c.B / 12;
        StringBuilder path;
        if (!paths.TryGetValue(key, out path)) paths.Add(key, path = new StringBuilder());
        path.AppendFormat(CultureInfo.InvariantCulture, "M{0:0.#},{1:0.#}L{2:0.#},{3:0.#}", x1, y1, x2, y2);
    }

    private static void Trace(Bitmap source, string destination) {
        double scale = 390.0 / Math.Max(source.Width, source.Height);
        int w = (int)Math.Round(source.Width * scale), h = (int)Math.Round(source.Height * scale);
        using (var small = new Bitmap(w, h, PixelFormat.Format32bppArgb)) {
            using (var graphics = Graphics.FromImage(small)) {
                graphics.CompositingMode = CompositingMode.SourceCopy;
                graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
                graphics.DrawImage(source, 0, 0, w, h);
            }
            var pixels = new Color[w, h];
            var luminance = new double[w, h];
            var smooth = new double[w, h];
            for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) {
                pixels[x,y] = small.GetPixel(x, y);
                luminance[x,y] = Luma(pixels[x,y]);
            }
            for (int y = 1; y < h-1; y++) for (int x = 1; x < w-1; x++) {
                double value = 0;
                for (int dy=-1;dy<=1;dy++) for (int dx=-1;dx<=1;dx++)
                    value += luminance[x+dx,y+dy] * (dx==0?2:1) * (dy==0?2:1);
                smooth[x,y] = value / 16;
            }
            var gradient = new double[w, h];
            var gx = new double[w, h];
            var gy = new double[w, h];
            for (int y = 2; y < h-2; y++) for (int x = 2; x < w-2; x++) {
                gx[x,y] = smooth[x+1,y] - smooth[x-1,y];
                gy[x,y] = smooth[x,y+1] - smooth[x,y-1];
                gradient[x,y] = Math.Sqrt(gx[x,y]*gx[x,y] + gy[x,y]*gy[x,y]);
            }

            var outside = new Dictionary<int, StringBuilder>();
            var interior = new Dictionary<int, StringBuilder>();
            for (int y = 2; y < h-2; y++) for (int x = 2; x < w-2; x++) {
                Color c = pixels[x,y];
                if (c.A < 126) continue;
                if (pixels[x-1,y].A < 126) Mark(outside,c,x-.5,y-.5,x-.5,y+.5);
                if (pixels[x+1,y].A < 126) Mark(outside,c,x+.5,y-.5,x+.5,y+.5);
                if (pixels[x,y-1].A < 126) Mark(outside,c,x-.5,y-.5,x+.5,y-.5);
                if (pixels[x,y+1].A < 126) Mark(outside,c,x-.5,y+.5,x+.5,y+.5);
                if (pixels[x-1,y].A < 208 || pixels[x+1,y].A < 208 || pixels[x,y-1].A < 208 || pixels[x,y+1].A < 208) continue;
                double g = gradient[x,y];
                if (g < 13) continue;
                int ux = Math.Abs(gx[x,y]) / g > .48 ? Math.Sign(gx[x,y]) : 0;
                int uy = Math.Abs(gy[x,y]) / g > .48 ? Math.Sign(gy[x,y]) : 0;
                if (g < gradient[x+ux,y+uy] || g < gradient[x-ux,y-uy]) continue;
                Color lighter = pixels[x+ux,y+uy];
                if (lighter.A > 208 && Luma(lighter) > Luma(c)) c = lighter;
                double dxLine = -gy[x,y] * .72 / g, dyLine = gx[x,y] * .72 / g;
                Mark(interior,c,x-dxLine,y-dyLine,x+dxLine,y+dyLine);
            }

            var svg = new StringBuilder();
            svg.AppendFormat("<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {0} {1}\" fill=\"none\" stroke-linecap=\"round\">", w, h);
            WriteLayer(svg, outside, "1.28", ".92");
            WriteLayer(svg, interior, ".94", ".88");
            svg.Append("</svg>");
            File.WriteAllText(destination, svg.ToString(), new UTF8Encoding(false));
        }
    }

    private static void WriteLayer(StringBuilder svg, Dictionary<int, StringBuilder> paths, string width, string opacity) {
        svg.Append("<g stroke-width=\"" + width + "\" opacity=\"" + opacity + "\">");
        foreach (var path in paths) {
            int r = ((path.Key >> 16) & 255) * 12 + 5;
            int g = ((path.Key >>  8) & 255) * 12 + 5;
            int b = (path.Key & 255) * 12 + 5;
            svg.AppendFormat("<path stroke=\"#{0:x2}{1:x2}{2:x2}\" d=\"{3}\"/>", r, g, b, path.Value);
        }
        svg.Append("</g>");
    }
}
"@
[ObjectPattern]::Slice($args[0], $args[1], $args[2], $args[3], $args[4], $args[5])
