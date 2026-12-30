// A public article reference, never the question, login or a URL supplied by
// a model. Both lookups and the raster download are bounded and fail closed.
const article = /^(pt|en)\/(?:(?:id\/([1-9]\d{0,8}))|(?:page\/([\p{L}\d][\p{L}\d '’().,-]{2,79})))$/u;
const plain = value => String(value || "").replace(/<[^>]*>/g," ")
  .replace(/&amp;/g,"&").replace(/&#39;/g,"'").replace(/&quot;/g,'"').replace(/\s+/g," ").trim();

const wikiFetch = (url, signal) => fetch(url, {
  signal, redirect: "manual", headers: { "User-Agent": "RevolutX/13.11 (https://pyyrho.github.io/revolutx/; revolutx.ai@gmail.com)" },
  cf: {cacheEverything:true,cacheTtlByStatus:{"200-299":86400,"400-599":0}},
});

// Use the same identified server client for discovery and for images. Only
// send the short public subject to Wikimedia. Keep accents in names.
const canonical = s => s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
export async function photoSources(query, signal) {
  const subject = query.match(/\b(?:fotos?|imagens|imagem)(?: reais?)? (?:de|do|da|dos|das)\s+(.+)$/i)?.[1]
    ?.replace(/(?:,?\s+(?:por favor|por gentileza|pra mim))?[?!.\s]*$/i,"").trim();
  if (!subject || !article.test("pt/page/"+subject)) return [];
  const lookup = async params => {
    const url = new URL("https://pt.wikipedia.org/w/api.php");
    url.search = new URLSearchParams({
      action:"query", ...params, prop:"extracts|pageimages",piprop:"name",pilicense:"free",
      exintro:"1",explaintext:"1",exchars:"850",exlimit:"3",format:"json",formatversion:"2",
    });
    const res = await wikiFetch(url,signal);
    if (!res.ok || !res.headers.get("Content-Type")?.startsWith("application/json") ||
        Number(res.headers.get("Content-Length")) > 96000) return [];
    const pages = (await res.json()).query?.pages;
    if (!Array.isArray(pages)) return [];
    return pages.filter(p=>p.ns===0 && Number.isSafeInteger(p.pageid) &&
        p.pageid>0 && p.title && p.extract && /\.(?:jpe?g|png|webp)$/i.test(p.pageimage))
      .sort((a,b)=>a.index-b.index)
      .map(p=>({title:p.title, excerpt:p.extract, via:"Wikipédia",url:url.origin+"/?curid="+p.pageid}));
  };
  const rows = await lookup({generator:"search",gsrsearch:subject,gsrlimit:"3"}).catch(()=>[]);
  const exact = rows.find(row => canonical(row.title) === canonical(subject));
  if (exact) return [exact];
  if (rows.length || signal.aborted) return rows;
  // A direct title lookup is still useful when the search index is unavailable.
  return lookup({titles:subject,redirects:"1"});
}

export async function illustration(key, read) {
  const ref = typeof key === "string" && article.exec(key);
  if (!ref) return;
  const signal = AbortSignal.timeout(7200);
  const get = url => wikiFetch(url, signal);
  async function lookup(host, params) {
    const url = new URL("https://" + host + "/w/api.php");
    url.search = new URLSearchParams({action:"query", ...params, format:"json",formatversion:"2"});
    const response = await get(url);
    if (!response.ok || !response.headers.get("Content-Type")?.startsWith("application/json")) return;
    const data = JSON.parse(await (await read(response, 96000)).text());
    return data.query?.pages?.[0];
  }
  const page = await lookup(ref[1] + ".wikipedia.org", {
    prop:"pageimages",piprop:"name",pilicense:"free",
    ...(ref[2] ? {pageids:ref[2]} : {titles:ref[3]}),
  });
  if (page?.ns !== 0 || !/^[^|/\\]{1,190}\.(?:jpe?g|png|webp)$/i.test(page.pageimage)) return;
  const file = await lookup("commons.wikimedia.org", {
    prop:"imageinfo",iiprop:"extmetadata|url",
    iiextmetadatafilter:"Artist|LicenseShortName|LicenseUrl|Attribution",
    titles:"File:" + page.pageimage,iiurlwidth:"500",
  });
  const image = file?.imageinfo?.[0], meta = image?.extmetadata;
  if (!meta || !(image.thumbwidth >= 160 && image.thumbwidth <= 1000 && image.thumbheight > 0 && image.thumbheight <= 1420) ||
      !/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/.test(image.descriptionurl)) return;
  const credit = plain(meta.Attribution?.value || meta.Artist?.value);
  const license = plain(meta.LicenseShortName?.value);
  const terms = license === "Public domain" ? "https://creativecommons.org/publicdomain/mark/1.0/" :
    String(meta.LicenseUrl?.value || "").replace(/^http:/,"https:");
  if (!credit || credit.length > 350 || !/^(?:Public domain|CC0(?: 1.0)?|CC BY(?:-SA)? [1-4]\.\d)$/i.test(license) ||
      !/^https:\/\/creativecommons\.org\/(?:licenses|publicdomain)\/[\w./-]+$/.test(terms)) return;
  const url = new URL(image.thumburl);
  if (!["https://upload.wikimedia.org","https://thumb.wikimedia.org"].includes(url.origin) ||
      url.username || url.password || !url.pathname.startsWith("/wikipedia/commons/thumb/")) return;
  const raw = await get(url);
  const mime = raw.headers.get("Content-Type")?.split(";")[0];
  if (!raw.ok || !/^image\/(?:jpeg|png|webp)$/.test(mime)) return;
  const bytes = new Uint8Array(await (await read(raw, 360000)).arrayBuffer());
  const expected = { "image/jpeg":[255,216,255], "image/png":[137,80,78,71,13,10,26,10], "image/webp":[82,73,70,70] };
  if (expected[mime].some((n,i) => bytes[i] !== n)) return;
  let binary = "";
  for (let i=0; i<bytes.length; i+=8192) binary += String.fromCharCode(...bytes.subarray(i,i+8192));
  return {credit,license,terms,source:image.descriptionurl, title:page.title, data:"data:" + mime + ";base64," + btoa(binary)};
}
