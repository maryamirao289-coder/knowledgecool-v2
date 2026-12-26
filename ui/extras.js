import {
  $,
  api,
  modal,
  select,
  identity,
  esc,
  toast,
  field,
  button as b,
} from "./view";
import { tr } from "./lang";
const upload =
  '<input type="file" accept="image/png,image/jpeg,image/webp" id="upload">';
export async function photo(file) {
  if (
    !file ||
    !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
    file.size > 10 * 1024 * 1024
  )
    throw Error(tr("请选择不超过 10 MB 的 PNG、JPEG 或 WebP"));
  try {
    const bitmap = await createImageBitmap(file);
    bitmap.close();
  } catch {
    throw Error(tr("图片无法解码，请换一张完整的 PNG、JPEG 或 WebP 图片。"));
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
let savedImage = "";
function paint(image, settings) {
  const style = document.body.style;
  style.backgroundImage = image
    ? 'linear-gradient(var(--veil),var(--veil)),url("' + image + '")'
    : "";
  style.backgroundSize = settings.fit === "contain" ? "contain" : "cover";
  style.backgroundRepeat = "no-repeat";
  style.setProperty(
    "--veil",
    "color-mix(in srgb,var(--bg) " +
      (settings.transparency ?? 77) +
      "%,transparent)",
  );
  style.setProperty("--blur", (settings.blur ?? 4) + "px");
}
export function wallpaper(data, cfg) {
  savedImage = data;
  paint(data, cfg.background || {});
}
export function appearance(cfg, save) {
  const prev = cfg.background || {};
  let image = savedImage,
    committed = false;
  const range = (label, id, value, max) =>
    field(
      tr(label),
      '<output id="' +
        id +
        'Out"></output><input type="range" min="0" max="' +
        max +
        '" id="' +
        id +
        '" value="' +
        value +
        '">',
    );
  const current = () => ({
    transparency: +$("#transparency").value,
    blur: +$("#blur").value,
    fit: $("#fit").value,
  });
  const preview = () => {
    document.documentElement.dataset.theme = $("#appearance").value;
    const prefs = current();
    $("#transparencyOut").textContent = prefs.transparency + "%";
    $("#blurOut").textContent = prefs.blur + " px";
    paint($("#reset").checked ? "" : image, prefs);
  };
  modal(
    tr("外观"),
    field(
      tr("主题"),
      select(
        "appearance",
        identity(["浅色", "深色", "海蓝", "森林"]),
        cfg.theme,
      ),
    ) +
      field(tr("自定义背景"), upload) +
      range("透明度", "transparency", prev.transparency ?? 77, 100) +
      range("模糊", "blur", prev.blur ?? 4, 24) +
      field(
        tr("图片适配"),
        select(
          "fit",
          { cover: tr("填充"), contain: tr("完整显示") },
          prev.fit || "cover",
        ),
      ) +
      '<label><input id="reset" type="checkbox"> ' +
      tr("移除背景") +
      "</label>" +
      '<label><input type="checkbox" id="localSuggestions" ' +
      (cfg.local_suggestions === false ? "" : "checked") +
      "> " +
      tr("输入关键词时提示本地同名笔记和标签") +
      "</label>" +
      '<label><input type="checkbox" id="homeRecent" ' +
      (cfg.home_recent === false ? "" : "checked") +
      "> " +
      tr("在工作台显示本次打开的笔记") +
      "</label>" +
      '<label><input type="checkbox" id="warnTemporary" ' +
      (cfg.warn_temporary === false ? "" : "checked") +
      "> " +
      tr("退出前提醒我未保存的临时会话") +
      "</label>",
    async () => {
      const delta = {
        theme: $("#appearance").value,
        background: current(),
        local_suggestions: $("#localSuggestions").checked,
        home_recent: $("#homeRecent").checked,
        warn_temporary: $("#warnTemporary").checked,
      };
      const next = $("#reset").checked ? "" : image;
      if (next !== savedImage) await api("wallpaper", next);
      await save(delta);
      committed = true;
      wallpaper(next, delta);
    },
  );
  const dialog = $("dialog");
  const uploadInput = dialog.querySelector("#upload");
  const submit = dialog.querySelector(".primary");
  dialog.querySelector(".fields").oninput = preview;
  let request = 0;
  uploadInput.onchange = async () => {
    if (!uploadInput.files[0]) return;
    const current = ++request;
    submit.disabled = true;
    $("#dialog-error").textContent = "";
    try {
      const next = await photo(uploadInput.files[0]);
      if (current === request && uploadInput.isConnected && dialog.open) {
        image = next;
        $("#reset").checked = false;
        preview();
      }
    } catch (err) {
      if (current === request && uploadInput.isConnected && dialog.open)
        $("#dialog-error").textContent = err.message;
    } finally {
      if (current === request) submit.disabled = false;
    }
  };
  dialog.addEventListener(
    "close",
    () => {
      if (!committed) {
        document.documentElement.dataset.theme = cfg.theme;
        paint(savedImage, prev);
      }
    },
    { once: true },
  );
  preview();
}
export function vision(w) {
  return `<div class="row wrap vision">${field(tr("选择图片或粘贴截图"), upload)}
 ${w.image ? `<div class="row photoActions"><button type="button" data-act="viewImage" title="${tr("查看原图")}" class="photoPreview"><img src="${esc(w.image)}" alt="${tr("提问图片")}"></button>${b("removeImage", "x", "", "icon", tr("移除图片"))}</div>` : ""}
 <div><label class="toggle"><input id="compress" type="checkbox" ${w.compress ? "checked" : ""}>${tr("压缩发送（最长边 2048 px）")}</label>
 <small id="imageInfo">${tr("默认原图，适合代码截图")}</small></div></div>`;
}
export function bindQuality(w, save) {
  const img = $(".vision img"),
    box = $("#compress"),
    info = $("#imageInfo");
  function update() {
    w.compress = box.checked;
    if (!img?.naturalWidth) return;
    const scale = w.compress
      ? Math.min(1, 2048 / Math.max(img.naturalWidth, img.naturalHeight))
      : 1;
    const width = Math.max(1, Math.round(img.naturalWidth * scale)),
      height = Math.max(1, Math.round(img.naturalHeight * scale));
    info.textContent =
      (w.compress ? tr("压缩图") : tr("原图")) +
      " · " +
      width +
      " × " +
      height +
      " px";
  }
  box.onchange = () => {
    update();
    save(w);
  };
  if (img) {
    img.onload = update;
    update();
  }
}
export function prepareImage(w) {
  if (!w.compress) return;
  const img = $(".vision img");
  if (!img?.naturalWidth) throw Error(tr("图片正在载入，请稍候"));
  const canvas = document.createElement("canvas");
  const scale = Math.min(
    1,
    2048 / Math.max(img.naturalWidth, img.naturalHeight),
  );
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const encoded = canvas.toDataURL("image/jpeg", 0.89);
  if (!encoded.startsWith("data:image/jpeg;base64,"))
    throw Error(tr("图片压缩失败，请改用原图。"));
  // Keep the source in memory only until the first answer arrives or the
  // user returns to the editor. Pins and retries use the actual sent image.
  w.originalImage = w.image;
  w.image = encoded;
}
export function illustrate(cfg, w, t, notify) {
  if (!cfg.image_api?.model)
    return toast(tr("请先在模型管理中配置独立生图接口"));
  const styles = {
    diagram: tr("工程拆解图"),
    poster: tr("科普海报"),
    sketch: tr("手绘笔记"),
    custom: tr("自定义"),
  };
  modal(
    tr("生图"),
    field(
      tr("内容"),
      select(
        "source",
        {
          all: tr("全部问答"),
          last: tr("最新回答"),
          ...(t.summary ? { summary: tr("综合总结") } : {}),
        },
        t.summary ? "summary" : "all",
      ),
    ) +
      field(tr("风格"), select("design", styles, "diagram")) +
      '<textarea hidden id="instructions" rows="4" placeholder="' +
      tr("描述画面、排版和配色") +
      '"></textarea><p>' +
      tr("所选文字将发给独立生图模型，可能产生费用。图片自动保存到文档目录。") +
      "</p><small>" +
      esc(cfg.image_api.model) +
      " · " +
      esc(cfg.image_api.base_url) +
      "</small>",
    () => {
      const style = $("#design").value,
        custom = $("#instructions").value.trim();
      if (style === "custom" && !custom) throw Error(tr("请填写生图提示词"));
      const source = $("#source").value;
      const text =
        source === "summary"
          ? t.summary
          : source === "last"
            ? t.messages.at(-1).content
            : t.messages.map((m) => m.content).join("\n\n");
      w.stop = false;
      w.request = crypto.randomUUID();
      w.running = true;
      t.pending = "生图";
      t.start = Date.now();
      t.profile = cfg.image_api.model;
      t.position = null;
      notify(w);
      api("illustrate", text, style, custom, w.request)
        .then((r) => {
          t.graphic = r;
          toast(
            tr("已保存 · ") + r.name + (r.warning ? " · " + tr(r.warning) : ""),
          );
        })
        .catch((err) => toast(w.stop ? tr("已中止") : err.message))
        .finally(() => {
          t.pending = "";
          w.request = null;
          w.running = false;
          notify(w);
        });
    },
    tr("生成并保存"),
  );
  $("#design").onchange = () =>
    ($("#instructions").hidden = $("#design").value !== "custom");
}
