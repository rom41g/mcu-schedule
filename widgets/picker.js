const roles = {
  group: { directory: "groups", template: "mgpu-schedule.json" },
  teacher: { directory: "teachers", template: "mgpu-teacher.json" },
};

function displayName(name, kind) {
  return (kind === "group" ? name.replace(/\s+_.*_$/, "") :
    name.replace(/\s*\((?:замена|зам\.?)\)/gi, "")).trim();
}

function searchKey(name) {
  return name.toLocaleLowerCase("ru").replace(/ё/g, "е").replace(/[-‑–]/g, "-");
}

export function personalizeWidget(template, name, kind, theme) {
  const widget = structuredClone(template);
  widget["3"] = "МГПУ · " + name;
  const layers = widget["1"];
  const sources = [...layers, ...(widget["36"] ?? []).map(variable => variable["3"])];
  const target = "  const target = " + JSON.stringify({ type: kind, name }) + ";";
  for (const layer of sources) {
    for (const segment of layer["66"] ?? []) {
      if (typeof segment["10"] === "string") {
        segment["10"] = segment["10"].replace(/^ *const target = .*;$/m, () => target);
      }
    }
  }
  const profile = layers.find(layer => layer.s === "Профиль");
  profile["66"][0]["10"] = "sendToWidgy(" + JSON.stringify(name) + ");";
  const width = Math.min(975, Math.max(240, name.length * 28 + 80));
  profile.d.a[0].a = width - 44;
  layers.find(layer => layer.s === "Профиль · фон").d.a[0].a = width;
  widget["2"] = widget["2"].map(color => {
    const separator = color.lastIndexOf("-");
    const rgba = color.slice(separator + 1);
    const chosen = theme === "dark" ? rgba.slice(8) : rgba.slice(0, 8);
    return color.slice(0, separator + 1) + chosen + chosen;
  });
  return widget;
}

export async function encodeWidgy(widget) {
  const input = new TextEncoder().encode(JSON.stringify(widget));
  if (typeof CompressionStream === "function") {
    let stream;
    try {
      stream = new CompressionStream("deflate-raw");
    } catch {
      // Older Safari versions support DEFLATE streams with a wrapper only.
    }
    if (stream) {
      return new Response(new Blob([input]).stream().pipeThrough(stream)).arrayBuffer();
    }
  }

  // Raw DEFLATE stored blocks keep the file importable without a compression API.
  const blockSize = 65535;
  const output = new Uint8Array(input.length + Math.ceil(input.length / blockSize) * 5);
  for (let start = 0, dest = 0; start < input.length;) {
    const length = Math.min(blockSize, input.length - start);
    const end = start + length;
    output[dest] = Number(end === input.length);
    output[dest + 1] = length & 255;
    output[dest + 2] = length >>> 8;
    output[dest + 3] = ~length & 255;
    output[dest + 4] = (~length >>> 8) & 255;
    output.set(input.subarray(start, end), dest + 5);
    start = end;
    dest += length + 5;
  }
  return output;
}

async function getJson(url) {
  const response = await fetch(url, { cache: "no-cache" });
  if (!response.ok) throw new Error("HTTP " + response.status);
  return response.json();
}

function insideTelegram(params) {
  const agent = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(agent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return params.get("client") === "telegram" || /Telegram/i.test(agent) ||
    /tgWebApp(?:Data|Platform)=/.test(location.hash) ||
    (ios && !agent.includes("Safari/"));
}

async function startPicker() {
  const role = document.getElementById("role");
  const search = document.getElementById("search");
  const profile = document.getElementById("profile");
  const download = document.getElementById("download");
  const share = document.getElementById("share");
  const copy = document.getElementById("copy");
  const manual = document.getElementById("manual-import");
  const json = document.getElementById("widget-json");
  const status = document.getElementById("status");
  const theme = document.getElementById("theme");
  const params = new URLSearchParams(location.search);
  const embedded = insideTelegram(params);
  const requestedTheme = params.get("theme");
  role.value = params.get("role") === "teacher" ? "teacher" : "group";
  theme.value = ["light", "dark"].includes(requestedTheme) ? requestedTheme :
    (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");

  let selection;
  let downloadUrl;
  const [index, group, teacher] = await Promise.all([
    getJson("../data/index.json"),
    getJson(roles.group.template),
    getJson(roles.teacher.template),
  ]);
  const templates = { group, teacher };
  const pasteInstructions = "В Widgy откройте «Создать → Импорт → Импортировать URL или JSON», вставьте данные и нажмите «Перейти».";

  async function prepareWidget() {
    selection = null;
    manual.hidden = true;
    json.value = "";
    copy.disabled = true;
    copy.classList.toggle("secondary", !embedded);
    share.hidden = true;
    download.hidden = embedded || !profile.value;
    download.removeAttribute("href");
    download.setAttribute("aria-disabled", "true");
    if (downloadUrl) {
      URL.revokeObjectURL(downloadUrl);
      downloadUrl = undefined;
    }
    const name = profile.value;
    if (!name) return;

    const widget = personalizeWidget(templates[role.value], name, role.value, theme.value);
    const prepared = { text: JSON.stringify(widget) };
    selection = prepared;
    copy.disabled = false;
    status.textContent = embedded ? "Скопируйте данные и импортируйте их в Widgy." : "";
    if (embedded && typeof navigator.canShare !== "function") return;

    try {
      const bytes = await encodeWidgy(widget);
      if (selection !== prepared) return;
      const filename = "MGPU-" + name.replace(/[<>:"/\\|?*]/g, "-") + "-" + theme.value + ".widgy";
      const file = new File([bytes], filename, { type: "application/octet-stream" });
      if (embedded) {
        if (typeof navigator.share === "function" && navigator.canShare({ files: [file] })) {
          prepared.file = file;
          share.hidden = false;
        }
      } else {
        downloadUrl = URL.createObjectURL(file);
        download.href = downloadUrl;
        download.download = filename;
        download.removeAttribute("aria-disabled");
      }
    } catch {
      if (selection === prepared) status.textContent = "Файл недоступен. Скопируйте данные для импорта в Widgy.";
    }
  }

  function updateProfiles(previous = profile.value) {
    const directory = roles[role.value].directory;
    const query = searchKey(search.value.trim());
    const names = [...new Set(Object.keys(index[directory]).map(name => displayName(name, role.value)))]
      .filter(name => searchKey(name).includes(query))
      .sort((a, b) => a.localeCompare(b, "ru", { numeric: true }));

    profile.replaceChildren(new Option("Выбрать расписание", "", true, true),
      ...names.map(name => new Option(name, name)));
    if (names.includes(previous)) profile.value = previous;
    if (names.length === 1) profile.value = names[0];
    profile.disabled = names.length === 0;
    status.textContent = names.length ? "" : "Совпадений нет.";
    prepareWidget();
  }

  function applyTheme() {
    document.documentElement.dataset.theme = theme.value;
  }
  theme.addEventListener("change", () => {
    applyTheme();
    prepareWidget();
  });
  applyTheme();

  role.addEventListener("change", () => {
    search.value = "";
    updateProfiles();
  });
  search.addEventListener("input", () => updateProfiles());
  profile.addEventListener("change", prepareWidget);
  download.addEventListener("click", () => {
    if (download.hasAttribute("href")) status.textContent = "Импортируйте скачанный файл в Widgy.";
  });
  share.addEventListener("click", async () => {
    const current = selection;
    if (!current?.file) return;
    try {
      await navigator.share({ files: [current.file] });
    } catch (error) {
      if (selection === current && error.name !== "AbortError") {
        status.textContent = "Скопируйте данные для импорта в Widgy.";
      }
    }
  });
  copy.addEventListener("click", async () => {
    const current = selection;
    if (!current) return;
    try {
      await navigator.clipboard.writeText(current.text);
      if (selection !== current) return;
      manual.hidden = true;
      status.textContent = "Данные скопированы. " + pasteInstructions;
    } catch {
      if (selection !== current) return;
      json.value = current.text;
      manual.hidden = false;
      json.focus();
      json.select();
      status.textContent = "Скопируйте выделенный текст. " + pasteInstructions;
    }
  });
  updateProfiles(displayName(params.get("profile") || "", role.value));
}

if (typeof document !== "undefined") startPicker().catch(() => {
  document.getElementById("status").textContent =
    "Не удалось загрузить список расписаний. Обновите страницу.";
});
