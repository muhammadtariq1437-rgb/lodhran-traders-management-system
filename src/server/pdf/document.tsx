import path from "node:path";
import fs from "node:fs";
import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { AppSettings } from "@/lib/settings-schema";

export type PdfColumn = { key: string; label: string; width: number; align?: "left" | "right" | "center" };
export type PdfTotal = { label: string; value: string; strong?: boolean; highlight?: boolean };
export type PdfSpec = {
  title: string;
  number?: string;
  date?: string;
  size: "A4" | "A5";
  orientation?: "portrait" | "landscape";
  status?: string; // e.g. VOIDED watermark text
  party?: { label: string; name: string; lines: string[] };
  fields?: [string, string][];
  columns: PdfColumn[];
  rows: Record<string, string>[];
  totals?: PdfTotal[];
  notes?: string[];
  showStamp?: boolean;
  subtitle?: string;
  emptyText?: string;
};

const NAVY = "#111C36", PRIMARY = "#243B80", SECONDARY = "#354A91", SOFT = "#C7D2FE", MUTED = "#64748B", LINE = "#E2E8F0";

const assetCache = new Map<string, Buffer | null>();
function asset(file: string) {
  if (!assetCache.has(file)) {
    const p = path.join(process.cwd(), "public", "brand", file);
    assetCache.set(file, fs.existsSync(p) ? fs.readFileSync(p) : null);
  }
  return assetCache.get(file) ?? null;
}

function makeStyles(size: "A4" | "A5") {
  const s = size === "A5" ? 0.82 : 1;
  return StyleSheet.create({
    page: { paddingTop: 28 * s, paddingBottom: 46 * s, paddingHorizontal: 30 * s, fontFamily: "Helvetica", fontSize: 9 * s, color: "#0F172A" },
    header: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", borderBottomWidth: 2, borderBottomColor: SECONDARY, paddingBottom: 8 * s, marginBottom: 10 * s },
    brand: { flexDirection: "row", alignItems: "center" },
    logo: { width: 46 * s, height: 46 * s, marginRight: 8 * s },
    bizName: { fontSize: 17 * s, fontFamily: "Helvetica-Bold", color: NAVY, letterSpacing: 0.6 },
    bizSub: { fontSize: 8.5 * s, color: SECONDARY, marginTop: 1 },
    bizLine: { fontSize: 8 * s, color: MUTED, marginTop: 1 },
    docTitle: { fontSize: 16 * s, fontFamily: "Helvetica-Bold", color: NAVY, textAlign: "right" },
    docMeta: { fontSize: 8.5 * s, color: MUTED, textAlign: "right", marginTop: 2 },
    infoRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: 10 * s },
    partyBox: { flexGrow: 1, flexBasis: 0, marginRight: 10 * s },
    label: { fontSize: 7.5 * s, color: MUTED, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 2 },
    partyName: { fontSize: 11 * s, fontFamily: "Helvetica-Bold", color: NAVY },
    fieldRow: { flexDirection: "row", borderBottomWidth: 0.6, borderBottomColor: SOFT, paddingVertical: 2.5 * s },
    fieldKey: { width: 82 * s, color: SECONDARY, fontFamily: "Helvetica-Bold" },
    th: { flexDirection: "row", backgroundColor: PRIMARY, color: "#FFFFFF", fontFamily: "Helvetica-Bold", paddingVertical: 5 * s },
    tr: { flexDirection: "row", borderBottomWidth: 0.6, borderBottomColor: LINE, paddingVertical: 4 * s },
    cell: { paddingHorizontal: 4 * s },
    totals: { marginTop: 8 * s, alignSelf: "flex-end", width: "52%" },
    totalRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 3 * s, paddingHorizontal: 6 * s, borderBottomWidth: 0.6, borderBottomColor: LINE },
    grand: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 6 * s, paddingHorizontal: 6 * s, backgroundColor: NAVY, color: "#FFFFFF", marginTop: 2 },
    notes: { marginTop: 10 * s, fontSize: 8 * s, color: MUTED },
    footer: { position: "absolute", bottom: 16 * s, left: 30 * s, right: 30 * s, flexDirection: "row", justifyContent: "space-between", borderTopWidth: 0.8, borderTopColor: SECONDARY, paddingTop: 4, fontSize: 7.5 * s, color: MUTED },
    stamp: { width: 82 * s, height: 82 * s, opacity: 0.85 },
    watermark: { position: "absolute", top: "40%", left: 0, right: 0, textAlign: "center", fontSize: 60, color: "#FECACA", fontFamily: "Helvetica-Bold", transform: "rotate(-24deg)" },
  });
}

function DocumentPdf({ spec, settings }: { spec: PdfSpec; settings: AppSettings }) {
  const st = makeStyles(spec.size);
  const logo = asset("icon-512.png");
  const stamp = spec.showStamp ? asset("stamp.png") : null;
  const b = settings.business;
  const totalWidth = spec.columns.reduce((a, c) => a + c.width, 0);
  const pct = (w: number) => `${(w / totalWidth) * 100}%`;
  return (
    <Document title={`${spec.title}${spec.number ? " " + spec.number : ""}`} author={b.name} creator={b.name} producer={b.name}>
      <Page size={spec.size} orientation={spec.orientation ?? "portrait"} style={st.page} wrap>
        {spec.status && <Text style={st.watermark} fixed>{spec.status}</Text>}
        <View style={st.header} fixed>
          <View style={st.brand}>
            {logo && <Image src={logo} style={st.logo} />}
            <View>
              <Text style={st.bizName}>{b.name.toUpperCase()}</Text>
              <Text style={st.bizSub}>{b.tagline}</Text>
              <Text style={st.bizLine}>{b.representative}{b.phones.length ? "  ·  " + b.phones.join("  ·  ") : ""}</Text>
              {b.address ? <Text style={st.bizLine}>{b.address}</Text> : null}
              {b.email ? <Text style={st.bizLine}>{b.email}</Text> : null}
            </View>
          </View>
          <View>
            <Text style={st.docTitle}>{spec.title}</Text>
            {spec.number && <Text style={st.docMeta}>No. {spec.number}</Text>}
            {spec.date && <Text style={st.docMeta}>Date: {spec.date}</Text>}
            {spec.subtitle && <Text style={st.docMeta}>{spec.subtitle}</Text>}
          </View>
        </View>

        {(spec.party || spec.fields?.length) && (
          <View style={st.infoRow}>
            {spec.party && (
              <View style={st.partyBox}>
                <Text style={st.label}>{spec.party.label}</Text>
                <Text style={st.partyName}>{spec.party.name}</Text>
                {spec.party.lines.filter(Boolean).map((l, i) => <Text key={i} style={{ color: MUTED, marginTop: 1 }}>{l}</Text>)}
              </View>
            )}
            {spec.fields && spec.fields.length > 0 && (
              <View style={{ flexGrow: 1, flexBasis: 0 }}>
                {spec.fields.map(([k, v]) => (
                  <View key={k} style={st.fieldRow}><Text style={st.fieldKey}>{k}</Text><Text style={{ flex: 1 }}>{v || "—"}</Text></View>
                ))}
              </View>
            )}
          </View>
        )}

        <View style={st.th} fixed>
          {spec.columns.map((c) => <Text key={c.key} style={[st.cell, { width: pct(c.width), textAlign: c.align ?? "left" }]}>{c.label}</Text>)}
        </View>
        {spec.rows.length === 0 && <Text style={{ padding: 8, color: MUTED }}>{spec.emptyText ?? "No records."}</Text>}
        {spec.rows.map((r, i) => (
          <View key={i} style={[st.tr, i % 2 === 1 ? { backgroundColor: "#F8FAFC" } : {}]} wrap={false}>
            {spec.columns.map((c) => <Text key={c.key} style={[st.cell, { width: pct(c.width), textAlign: c.align ?? "left", fontFamily: r.__bold ? "Helvetica-Bold" : "Helvetica" }]}>{r[c.key] ?? ""}</Text>)}
          </View>
        ))}

        {spec.totals && spec.totals.length > 0 && (
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end" }} wrap={false}>
            <View style={{ width: "40%", alignItems: "center", paddingTop: 10 }}>{stamp && <Image src={stamp} style={st.stamp} />}</View>
            <View style={st.totals}>
              {spec.totals.map((t) => t.highlight ? (
                <View key={t.label} style={st.grand}><Text style={{ fontFamily: "Helvetica-Bold" }}>{t.label}</Text><Text style={{ fontFamily: "Helvetica-Bold", fontSize: spec.size === "A5" ? 10 : 12 }}>{t.value}</Text></View>
              ) : (
                <View key={t.label} style={st.totalRow}><Text style={{ color: t.strong ? NAVY : MUTED, fontFamily: t.strong ? "Helvetica-Bold" : "Helvetica" }}>{t.label}</Text><Text style={{ fontFamily: t.strong ? "Helvetica-Bold" : "Helvetica" }}>{t.value}</Text></View>
              ))}
            </View>
          </View>
        )}
        {!spec.totals?.length && stamp && <View style={{ alignItems: "flex-end", marginTop: 12 }} wrap={false}><Image src={stamp} style={st.stamp} /></View>}

        {spec.notes && spec.notes.filter(Boolean).length > 0 && (
          <View style={st.notes} wrap={false}>{spec.notes.filter(Boolean).map((n, i) => <Text key={i} style={{ marginTop: 2 }}>{n}</Text>)}</View>
        )}

        <View style={st.footer} fixed>
          <Text>{b.footer || "We deal in all kinds of poultry medicine"}{spec.number ? `  ·  ${spec.number}` : ""}</Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}

export async function renderPdf(spec: PdfSpec, settings: AppSettings): Promise<Buffer> {
  return renderToBuffer(<DocumentPdf spec={spec} settings={settings} />);
}
