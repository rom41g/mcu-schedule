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
  const schedule = layers.find(layer => layer.s === "Расписание")["66"][0];
  schedule["10"] = schedule["10"].replace(
      /^const target = .*;$/m, () => "const target = " + JSON.stringify({ type: kind, name }) + ";"
    );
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
  const response = await fetch(url);
  if (!response.ok) throw new Error("HTTP " + response.status);
  return response.json();
}

async function startPicker() {
  const role = document.getElementById("role");
  const search = document.getElementById("search");
  const profile = document.getElementById("profile");
  const button = document.getElementById("download");
  const theme = document.getElementById("theme");
  const params = new URLSearchParams(location.search);
  const requestedTheme = params.get("theme");
  role.value = params.get("role") === "teacher" ? "teacher" : "group";
  theme.value = ["light", "dark"].includes(requestedTheme) ? requestedTheme :
    (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  const applyTheme = () => { document.documentElement.dataset.theme = theme.value; };
  theme.addEventListener("change", applyTheme);
  applyTheme();
  const status = document.getElementById("status");
  const index = await getJson("../data/index.json");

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
    button.disabled = !profile.value;
    status.textContent = names.length ? "" : "Совпадений нет.";
  }

  role.addEventListener("change", () => {
    search.value = "";
    updateProfiles();
  });
  search.addEventListener("input", () => updateProfiles());
  profile.addEventListener("change", () => { button.disabled = !profile.value; });
  button.addEventListener("click", async () => {
    const { value: name } = profile;
    const kind = role.value;
    const selectedTheme = theme.value;
    if (!name) return;
    button.disabled = true;
    try {
      const template = await getJson(roles[kind].template);
      const widget = personalizeWidget(template, name, kind, selectedTheme);
      const file = await encodeWidgy(widget);
      const url = URL.createObjectURL(new Blob([file], { type: "application/octet-stream" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "MGPU-" + name.replace(/[<>:"/\\|?*]/g, "-") + "-" + selectedTheme + ".widgy";
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      status.textContent = "Импортируйте скачанный файл в Widgy.";
    } catch {
      status.textContent = "Скачать виджет не удалось. Попробуйте ещё раз.";
    } finally {
      button.disabled = !profile.value;
    }
  });
  updateProfiles(displayName(params.get("profile") || "", role.value));
}

if (typeof document !== "undefined") startPicker().catch(() => {
  document.getElementById("status").textContent =
    "Не удалось загрузить список расписаний. Обновите страницу.";
});
