const ENDPOINT = "https://munteancd--catvton-web.modal.run/tryon";
const MAX_SIDE = 1024; // longest edge sent to the server

const $ = (id) => document.getElementById(id);
const statusEl = $("status");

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

// --- read a file, downscale, return base64 (no data: prefix) ---
// Load via <img> (not createImageBitmap): the <img> decoder supports more
// formats on mobile (notably AVIF on Android), where createImageBitmap throws
// "The source image could not be decoded". <img> also applies EXIF orientation.
async function fileToB64(file) {
  const url = URL.createObjectURL(file);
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
    const dataUrl = canvas.toDataURL("image/jpeg", 0.9);
    return dataUrl.split(",")[1];
  } finally {
    URL.revokeObjectURL(url);
  }
}

// --- preview thumbnails ---
function wirePreview(inputId, imgId) {
  $(inputId).addEventListener("change", (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const img = $(imgId);
    img.src = URL.createObjectURL(f);
    img.hidden = false;
  });
}
wirePreview("person", "personPrev");
wirePreview("cloth", "clothPrev");

function setStatus(msg) {
  statusEl.textContent = msg || "";
  statusEl.hidden = !msg;
}

async function postTryon(personB64, clothB64, category, password) {
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ person: personB64, cloth: clothB64, category, password }),
  });
  if (res.status === 401) throw new Error("Parolă incorectă");
  if (!res.ok) throw new Error("Eroare server (" + res.status + ")");
  const out = await res.json();
  return "data:image/png;base64," + out.image;
}

$("go").addEventListener("click", async () => {
  const personFile = $("person").files[0];
  const clothFile = $("cloth").files[0];
  if (!personFile || !clothFile) { setStatus("Pune ambele poze."); return; }

  const password = await getPassword();
  if (!password) { setStatus("Ai nevoie de parolă."); return; }

  $("go").disabled = true;
  setStatus("Se pornește motorul, prima dată durează ~30-60s…");
  try {
    const [p, c] = await Promise.all([fileToB64(personFile), fileToB64(clothFile)]);
    const category = $("category").value;
    let url;
    try {
      url = await postTryon(p, c, category, password);
    } catch (e) {
      if (e.message.includes("incorectă")) { localStorage.removeItem("tryon_pw"); throw e; }
      // one automatic retry for transient cold-start / stream errors
      setStatus("Reîncerc…");
      url = await postTryon(p, c, category, password);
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

// "Altă haină" — keep person photo, reset garment + result
$("again").addEventListener("click", () => {
  $("cloth").value = ""; $("clothPrev").hidden = true;
  $("resultBox").hidden = true;
});

// register service worker
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js");
}
