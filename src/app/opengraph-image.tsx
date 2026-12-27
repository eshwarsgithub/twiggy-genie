import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";

export const alt = "Twiggy Genie: order food from any AI assistant";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** The picture shown when someone shares a link. Made once, during the build. */
export default async function Image() {
  const plates = await Promise.all(["dosa", "paneer"].map(async (name) =>
    `data:image/svg+xml;base64,${(await readFile(path.join(process.cwd(), "public/dishes", `${name}.svg`))).toString("base64")}`));
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 70px", background: "#ffc22e", color: "#2a1208" }}>
      <div style={{ display: "flex", flexDirection: "column", width: 690, gap: 28 }}>
        <div style={{ fontSize: 40, color: "#c22316" }}>Twiggy Genie</div>
        <div style={{ fontSize: 84, lineHeight: 1.02, letterSpacing: -3, color: "#c22316" }}>Order food from any AI assistant.</div>
        <div style={{ fontSize: 32, lineHeight: 1.35 }}>It checks your diet and allergies, and orders only after you say yes.</div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {plates.map((src, i) => <img key={i} src={src} width={270} height={270} alt="" style={{ marginLeft: i * 70 }} />)}
      </div>
    </div>, size);
}
