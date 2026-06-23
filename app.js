const ENDPOINT = "https://munteancd--catvton-web.modal.run/tryon";
const MAX_SIDE = 1024; // longest edge sent to the server
const PERSON_KEY = "tryon_person"; // remembered person photo (base64 jpeg)

const $ = (id) => document.getElementById(id);
const statusEl = $("status");

// --- request state ---
// personB64: base64 jpeg of the person (uploaded or remembered)
// clothB64 : base64 jpeg of the garment (uploaded or shared)
// clothUrl : a pasted image URL (server downloads it) — mutually exclusive with clothB64
let personB64 = null;
let clothB64 = null;
let clothUrl = null;

// --- password (stored in localStorage, prompted once) ---
function getPassword() {
  let pw = localStorage.getItem("tryon_pw");
  if (pw) return Promise.resolve(pw);
  return new Promise((resolve) => {
    const dlg = $("pwDialog");
    dlg.showModal();
    dlg.addEventListener("close", () => {
      pw = $("pwInput").value.trim();
      if (pw) localStorage.setItem("tryon_pw", pw);
      resolve(pw);
    }, { once: true });
  });
}

// --- decode a Blob/File via <img>, downscale, return base64 jpeg (no data: prefix) ---
// <img> decodes more formats than createImageBitmap on mobile (notably AVIF on
// Android) and applies EXIF orientation.
async function blobToB64(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error("Nu pot citi imaginea (format neacceptat)."));
      im.src = url;
    });
    let width = img.naturalWidth, height = img.naturalHeight;
    const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
    width = Math.round(width * scale);
    height = Math.round(height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = height;
    canvas.getContext("2d").drawImage(img, 0, 0, width, height);
    return canvas.toDataURL("image/jpeg", 0.9).split(",")[1];
  } finally {
    URL.revokeObjectURL(url);
  }
}

function showPreview(imgId, src) {
  const img = $(imgId);
  img.src = src;
  img.hidden = false;
}

function setStatus(msg) {
  statusEl.textContent = msg || "";
  statusEl.hidden = !msg;
}

// --- person: convert, preview, and remember on this device ---
async function setPerson(blob) {
  personB64 = await blobToB64(blob);
  showPreview("personPrev", "data:image/jpeg;base64," + personB64);
  try { localStorage.setItem(PERSON_KEY, personB64); } catch (_) {}
}

// --- garment from a file/blob (upload or Android share) ---
async function setClothFromBlob(blob) {
  clothB64 = await blobToB64(blob);
  clothUrl = null;
  $("clothUrl").value = "";
  showPreview("clothPrev", "data:image/jpeg;base64," + clothB64);
}

// --- garment from a pasted URL (server downloads it) ---
function setClothFromUrl(url) {
  clothUrl = url.trim() || null;
  if (clothUrl) {
    clothB64 = null;
    $("cloth").value = "";
    showPreview("clothPrev", clothUrl); // <img> can display cross-origin
  }
}

// --- wire inputs ---
$("person").addEventListener("change", (e) => {
  const f = e.target.files[0];
  if (f) setPerson(f).catch((err) => setStatus(err.message));
});
$("cloth").addEventListener("change", (e) => {
  const f = e.target.files[0];
  if (f) setClothFromBlob(f).catch((err) => setStatus(err.message));
});
$("clothUrl").addEventListener("change", (e) => setClothFromUrl(e.target.value));

async function postTryon(payloadImages, category, password) {
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...payloadImages, category, password }),
  });
  if (res.status === 401) throw new Error("Parolă incorectă");
  if (!res.ok) throw new Error("Eroare server (" + res.status + ")");
  const out = await res.json();
  return "data:image/png;base64," + out.image;
}

$("go").addEventListener("click", async () => {
  if (!personB64) { setStatus("Pune o poză cu tine."); return; }
  if (!clothB64 && !clothUrl) { setStatus("Pune o haină (poză sau link)."); return; }

  const password = await getPassword();
  if (!password) { setStatus("Ai nevoie de parolă."); return; }

  const images = { person: personB64 };
  if (clothB64) images.cloth = clothB64; else images.cloth_url = clothUrl;
  const category = $("category").value;

  $("go").disabled = true;
  setStatus("Se pornește motorul, prima dată durează ~30-60s…");
  try {
    let url;
    try {
      url = await postTryon(images, category, password);
    } catch (e) {
      if (e.message.includes("incorectă")) { localStorage.removeItem("tryon_pw"); throw e; }
      setStatus("Reîncerc…");
      url = await postTryon(images, category, password); // one retry for cold-start
    }
    $("result").src = url;
    $("download").href = url;
    $("resultBox").hidden = false;
    setStatus("");
  } catch (e) {
    setStatus(e.message || "A apărut o eroare.");
  } finally {
    $("go").disabled = false;
  }
});

// "Altă haină" — keep person, reset garment + result
$("again").addEventListener("click", () => {
  clothB64 = null; clothUrl = null;
  $("cloth").value = ""; $("clothUrl").value = ""; $("clothPrev").hidden = true;
  $("resultBox").hidden = true;
});

// --- on load: restore remembered person, and pick up an Android-shared image ---
(async () => {
  const remembered = localStorage.getItem(PERSON_KEY);
  if (remembered) {
    personB64 = remembered;
    showPreview("personPrev", "data:image/jpeg;base64," + remembered);
  }
  if (new URLSearchParams(location.search).has("shared")) {
    try {
      const cache = await caches.open("tryon-share");
      const resp = await cache.match("shared-image");
      if (resp) {
        await setClothFromBlob(await resp.blob());
        await cache.delete("shared-image");
        setStatus("Haina partajată e gata — apasă „Îmbracă-mă”.");
      }
    } catch (_) {}
    history.replaceState({}, "", "./");
  }
})();

// register service worker
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js");
}
