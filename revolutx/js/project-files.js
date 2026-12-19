import { parseFiles } from "./workspace.js";
import {
  exportsFor,
  formats,
  slidesOf,
  rowsOf,
  cellNumber,
} from "./projects.js";
import { miniHTML } from "./creative.js";
import { strToU8, zipSync } from "./zip.js";
import { esc } from "./icons.js";
import { release } from "./updates.js";

const mime = "application/vnd.openxmlformats-officedocument.";
const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const schema = "http://schemas.openxmlformats.org/";
const rel = schema + "officeDocument/2006/relationships";
const encode = (s) =>
  esc(s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, ""));
function pack(entries) {
  return zipSync(
    Object.fromEntries(
      Object.entries(entries).map(([path, text]) => [path, strToU8(text)]),
    ),
    { level: 5 },
  );
}
function office(parts, types, links = {}) {
  const relations = (links) =>
    xml +
    '<Relationships xmlns="' +
    schema +
    'package/2006/relationships">' +
    Object.entries(links)
      .map(
        ([key, d], i) =>
          '<Relationship Id="rId' +
          (i + 1) +
          '" Type="' +
          rel +
          "/" +
          key +
          '" Target="' +
          d +
          '"/>',
      )
      .join("") +
    "</Relationships>";
  const main = Object.keys(parts)[0];
  const files = {
    "[Content_Types].xml":
      xml +
      '<Types xmlns="' +
      schema +
      'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      Object.keys(parts)
        .map(
          (path, i) =>
            '<Override PartName="/' +
            path +
            '" ContentType="' +
            mime +
            types[i] +
            '+xml"/>',
        )
        .join("") +
      "</Types>",
    "_rels/.rels": relations({ officeDocument: main }),
  };
  if (Object.keys(links).length)
    files[main.replace("/", "/_rels/") + ".rels"] = relations(links);
  for (const [name, data] of Object.entries(parts)) files[name] = xml + data;
  return pack(files);
}

export function word(text) {
  const lines = text
    .split("\n")
    .map((line) => {
      const h = line.match(/^(#{1,6})\s+/)?.[1].length;
      const size = h ? [0, 40, 32, 27, 26, 25, 24][h] : 22;
      const runs = line
        .replace(/^#{1,6}\s+/, "")
        .replace(/^[-*]\s+/, "• ")
        .split(/(\*\*[^*]+\*\*)/g)
        .map(
          (part, i) =>
            "<w:r><w:rPr>" +
            (h || i % 2 ? "<w:b/>" : "") +
            '<w:sz w:val="' +
            size +
            '"/></w:rPr><w:t xml:space="preserve">' +
            encode(i % 2 ? part.slice(2, -2) : part) +
            "</w:t></w:r>",
        )
        .join("");
      return (
        "<w:p><w:pPr>" +
        (h ? "<w:keepNext/>" : "") +
        '<w:spacing w:after="110" w:line="310" w:lineRule="auto"/>' +
        (h ? '<w:outlineLvl w:val="' + (h - 1) + '"/>' : "") +
        "</w:pPr>" +
        runs +
        "</w:p>"
      );
    })
    .join("");
  return office(
    {
      "word/document.xml":
        '<w:document xmlns:w="' +
        schema +
        'wordprocessingml/2006/main"><w:body>' +
        lines +
        '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1200" w:right="1200" w:bottom="1200" w:left="1200" w:header="500" w:footer="500" w:gutter="0"/></w:sectPr></w:body></w:document>',
    },
    ["wordprocessingml.document.main"],
  );
}
function col(i) {
  return (
    (i >= 26 ? String.fromCharCode(64 + Math.floor(i / 26)) : "") +
    String.fromCharCode(65 + (i % 26))
  );
}
export function excel(data) {
  const ns = ' xmlns="' + schema + 'spreadsheetml/2006/main"';
  const cols = data[0]
    .map(
      (_, i) =>
        '<col min="' +
        (i + 1) +
        '" max="' +
        (i + 1) +
        '" width="' +
        Math.min(60, Math.max(12, ...data.map((r) => r[i].length + 4))) +
        '" customWidth="1"/>',
    )
    .join("");
  const rows = data
    .map(
      (row, j) =>
        '<row r="' +
        (j + 1) +
        '">' +
        row
          .map((v, i) => {
            if (v.length > 32767)
              throw Error("Uma célula excede o limite do Excel.");
            const n = j ? cellNumber(v) : null;
            return (
              '<c r="' +
              col(i) +
              (j + 1) +
              '" ' +
              (n === null
                ? 't="inlineStr"><is><t xml:space="preserve">' +
                  encode(v) +
                  "</t></is>"
                : 't="n"><v>' + n + "</v>") +
              "</c>"
            );
          })
          .join("") +
        "</row>",
    )
    .join("");
  return office(
    {
      "xl/workbook.xml":
        "<workbook" +
        ns +
        ' xmlns:r="' +
        rel +
        '"><sheets><sheet name="Dados" sheetId="1" r:id="rId1"/></sheets></workbook>',
      "xl/worksheets/sheet1.xml":
        "<worksheet" +
        ns +
        '><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' +
        cols +
        "</cols><sheetData>" +
        rows +
        '</sheetData><autoFilter ref="A1:' +
        col(data[0].length - 1) +
        data.length +
        '"/></worksheet>',
    },
    ["spreadsheetml.sheet.main", "spreadsheetml.worksheet"],
    { worksheet: "worksheets/sheet1.xml" },
  );
}
export function csv(rows) {
  return (
    "\ufeff" +
    rows
      .map((row) =>
        row
          .map((v) => {
            // Quote all cells, and neutralize formulas even after whitespace or control characters.
            if (
              /^[\s\u0000-\u001f]*[=+@\-＝＋＠－]/.test(v) &&
              cellNumber(v) === null
            )
              v = "'" + v;
            return '"' + v.replace(/"/g, '""') + '"';
          })
          .join(";"),
      )
      .join("\r\n")
  );
}
export const asset = (path) =>
  new URL("../vendor/" + path + "?rx=" + release, import.meta.url).href;
async function slides(source) {
  const rows = slidesOf(source);
  if (!window.PptxGenJS)
    await new Promise((ok, no) => {
      const tag = document.createElement("script");
      tag.src = asset("pptxgen.js");
      tag.onload = ok;
      tag.onerror = () =>
        no(Error("Conecte-se para carregar o exportador de apresentações."));
      document.head.append(tag);
    });
  const deck = new window.PptxGenJS();
  deck.layout = "LAYOUT_WIDE";
  deck.author = "Revolutx";
  rows.forEach(([heading, ...lines], i) => {
    const slide = deck.addSlide(),
      ink = i ? "222329" : "F5F2E9",
      accent = i ? "965333" : "F6B984";
    slide.background = { color: i ? "F7F5EF" : "171821" };
    const style = {
      fontFace: "Arial",
      color: ink,
      margin: 0,
      fit: "shrink",
      valign: "middle",
      x: 0.9,
      w: 11.5,
    };
    slide.addText(
      String(i + 1).padStart(2, "0") +
        "   /   " +
        String(rows.length).padStart(2, "0"),
      { ...style, y: 0.45, h: 0.4, fontSize: 15, color: accent, bold: true },
    );
    slide.addText(heading, {
      ...style,
      y: 1,
      h: 1.85,
      fontSize: heading.length > 45 ? 32 : 44,
      bold: true,
    });
    slide.addText(lines.join("\n"), {
      ...style,
      y: 3.1,
      h: 3.75,
      valign: "top",
      fontSize: lines.join("").length > 300 ? 17 : 23,
      paraSpaceAfter: 8,
    });
  });
  return deck.write({ outputType: "blob", compression: true });
}
export async function download(kind, source, ext, title, sources = []) {
  if (!Object.hasOwn(formats, kind) || !exportsFor(kind).includes(ext)) return;
  const name =
    (title || formats[kind].name)
      .normalize("NFC")
      .replace(/[^\p{L}\p{N} _-]/gu, "")
      .trim()
      .slice(0, 70) || "Revolutx";
  const refs = sources.length
    ? "\n\n## Fontes\n\n" +
      sources.map((r) => "- " + r.title + " · " + r.url).join("\n")
    : "";
  if (kind === "mini" && ext !== "json") source = miniHTML(source);
  let data = source,
    type = "text/plain;charset=utf-8";
  switch (ext) {
    case "pdf":
      window.print();
      return;
    case "md":
      if (kind === "document" || kind === "report") data += refs;
      break;
    case "html":
      type = "text/html;charset=utf-8";
      break;
    case "zip":
      data =
        kind === "workspace"
          ? pack(
              Object.fromEntries(
                parseFiles(source).map((f) => [f.path, f.content]),
              ),
            )
          : pack({
              "index.html": source,
              ...(refs ? { "fontes.txt": refs.trim() } : {}),
            });
      type = "application/zip";
      break;
    case "csv":
      data = csv(rowsOf(source));
      type = "text/csv;charset=utf-8";
      break;
    case "xlsx":
      data = excel(rowsOf(source));
      type = mime + "spreadsheetml.sheet";
      break;
    case "docx":
      data = word(source + refs);
      type = mime + "wordprocessingml.document";
      break;
    case "pptx":
      data = await slides(source);
      type = mime + "presentationml.presentation";
      break;
  }
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name + "." + ext;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
