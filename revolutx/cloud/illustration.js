// A public article reference, never the question, login or a URL supplied by
// a model. Both lookups and the raster download are bounded and fail closed.
const article = /^(pt|en)\/(?:(?:id\/([1-9]\d{0,8}))|(?:page\/([\p{L}\d][\p{L}\d '’().,-]{2,79})))$/u;
const plain = value => String(value || "").replace(/<[^>]*>/g," ")
  .replace(/&amp;/g,"&").replace(/&#39;/g,"'").replace(/&quot;/g,'"').replace(/\s+/g," ").trim();

export async function illustration(key, read) {
  const ref = typeof key === "string" && article.exec(key);
  if (!ref) return;
  const signal = AbortSignal.timeout(7200);
  const get = url => fetch(url, {
    signal, redirect: "manual", headers: { "User-Agent": "RevolutX/13.8 (https://pyyrho.github.io/revolutx/; revolutx.ai@gmail.com)" },
    cf: {cacheEverything:true,cacheTtlByStatus:{"200-299":86400,"400-599":0}},
  });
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
