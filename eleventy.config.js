/**
 * Eleventy — plonemraz.github.io
 *
 * Mặt tiền (index.html) KHÔNG đi qua Eleventy: nó được chép thẳng.
 * Eleventy chỉ dựng phần bên trong, tức /vault/.
 */
// v7 xuat theo kieu ESM, ban CommonJS nam o .default
const Image = require("@11ty/eleventy-img").default;
const path = require("path");
const gemsGroups = require("./_data/gemsGroups.json");

/* Sinh ảnh lúc build: bản nhỏ cho lưới, bản lớn cho lightbox.
   Không phục vụ file gốc — bản 2000px WebP đã thừa cho màn hình,
   mà nhẹ hơn ảnh gốc hàng chục lần. */
const IMG = { widths: [400, 2000], formats: ["webp"], outputDir: "_site/img/",
              urlPath: "/img/", sharpWebpOptions: { quality: 82 } };

module.exports = function (eleventyConfig) {
  // --- Chép nguyên trạng, không xử lý ---
  eleventyConfig.addPassthroughCopy({ "index.html": "index.html" });
  eleventyConfig.addPassthroughCopy({ "theme.css": "theme.css" });
  // Giữ URL công khai là /corpus/... dù file đã chuyển vào content/,
  // để mọi liên kết cũ từ bên ngoài vẫn sống.
  eleventyConfig.addPassthroughCopy({ "content/corpus": "corpus" });
  eleventyConfig.addPassthroughCopy({ "content/books": "books" });

  /* File xác minh chủ sở hữu của Google/Bing phải nằm đúng nguyên
     tên ở gốc site. Eleventy coi mọi .html là template và đổi thành
     URL dạng thư mục (/google-abc/ thay vì /google-abc.html), nên
     phải chép nguyên trạng và loại khỏi khâu dựng trang. */
  eleventyConfig.addPassthroughCopy("google*.html");
  eleventyConfig.addPassthroughCopy("BingSiteAuth.xml");
  eleventyConfig.addPassthroughCopy({ visual: "visual" });
  eleventyConfig.addPassthroughCopy({ assets: "assets" });

  // --- Không dựng thành trang ---
  eleventyConfig.ignores.add("README.md");
  eleventyConfig.ignores.add("CLAUDE.md"); // luật làm việc, không phải một trang
  eleventyConfig.ignores.add("index.html");
  eleventyConfig.ignores.add("google*.html");
  eleventyConfig.ignores.add("content/corpus/**");
  eleventyConfig.ignores.add("visual/**");
  eleventyConfig.ignores.add("content/**/*.docx");
  eleventyConfig.ignores.add("content/**/*.txt");
  eleventyConfig.ignores.add("content/p's gems/**");
  eleventyConfig.ignores.add("content/books/**");

  /* Neo tiêu đề. markdown-it không tự gắn `id`, nên mọi liên kết dạng
     `...#64-emission-log` đều rơi về đầu trang. Các chương GEMs được
     chép nguyên văn từ repo và trỏ vào nhau bằng đúng những neo đó,
     nên `id` phải trùng khít slug của GitHub — nếu không, liên kết
     chết mà không báo lỗi.

     Quy tắc của GitHub: hạ chữ thường, bỏ mọi ký tự ngoài [a-z0-9 _-],
     rồi đổi khoảng trắng thành gạch nối. Dấu chấm trong "6.4" biến mất
     nên còn "64-emission-log"; dấu "/" trong "on-body / off-body" để
     lại hai khoảng trắng nên thành gạch đôi "on-body--off-body". Trùng
     id thì nối thêm -1, -2 như GitHub. */
  const ghSlug = (s) =>
    String(s).toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, "").trim().replace(/ /g, "-");

  eleventyConfig.amendLibrary("md", (md) => {
    md.core.ruler.push("heading_ids", (state) => {
      const seen = new Map();
      state.tokens.forEach((tok, i) => {
        if (tok.type !== "heading_open" || tok.attrGet("id")) return;
        const base = ghSlug(state.tokens[i + 1].content);
        if (!base) return;
        const n = seen.get(base) || 0;
        seen.set(base, n + 1);
        tok.attrSet("id", n ? `${base}-${n}` : base);
      });
    });
  });

  // --- Ảnh: <picture> hai cỡ, tải lười ---
  eleventyConfig.addAsyncShortcode("photo", async function (src, alt, cls) {
    const meta = await Image(src, IMG);
    const thumb = meta.webp[0];
    const full = meta.webp[meta.webp.length - 1];
    return `<a class="${cls || "shot"}" href="${full.url}"
      data-full="${full.url}" data-w="${full.width}" data-h="${full.height}">
      <img src="${thumb.url}" width="${thumb.width}" height="${thumb.height}"
           alt="${(alt || "").replace(/"/g, "&quot;")}" loading="lazy" decoding="async">
    </a>`;
  });

  /* --- Bản dịch: mỗi bản một URL riêng ---
     Bản dịch nằm trong thư mục `i18n/` của mục, ví dụ
     content/blog/i18n/gian.en.md, khai `translationOf: gian` và `lang`.
     URL của nó là /<lang>/ đặt trước URL bài gốc (i18n.json). Collection
     `posts` chỉ quét content/blog/*.md nên bản dịch không lọt vào danh
     sách bài, feed, search hay llms.txt; sitemap thì có, kèm hreflang.
     `alternates` trả về cả nhóm — bài gốc và mọi bản dịch của nó — cho
     bất kỳ trang nào trong nhóm, để <head> và nút chuyển ngữ dùng. */
  const groups = new Map();   // URL của một trang trong nhóm -> nhóm
  eleventyConfig.addCollection("translations", (api) => {
    groups.clear();
    const all = api.getAll();
    const items = api.getFilteredByGlob("content/*/i18n/*.md");
    for (const t of items) {
      const section = t.inputPath.split("/").slice(-3)[0];
      const origUrl = `/vault/${section}/${t.data.translationOf}/`;
      const orig = all.find((p) => p.url === origUrl);
      if (!orig) throw new Error(`${t.inputPath}: no original at ${origUrl}`);
      let group = groups.get(origUrl);
      if (!group) {
        group = [{ lang: orig.data.lang || "en", url: origUrl, title: orig.data.title, original: true }];
        groups.set(origUrl, group);
      }
      group.push({ lang: t.data.lang, url: t.url, title: t.data.title, original: false });
      groups.set(t.url, group);
    }
    return items;
  });
  eleventyConfig.addFilter("alternates", (url) => groups.get(url) || []);

  // --- Bài viết, mới nhất lên đầu ---
  eleventyConfig.addCollection("posts", (api) =>
    api.getFilteredByGlob("content/blog/*.md").sort((a, b) => b.date - a.date)
  );

  eleventyConfig.addCollection("fiction", (api) =>
    api.getFilteredByGlob("content/fiction/*.md").sort((a, b) => b.date - a.date)
  );
  eleventyConfig.addCollection("code", (api) =>
    api.getFilteredByGlob("content/vibe-coding/*.md").sort((a, b) => b.date - a.date)
  );
  /* Gem's Space — bài do trợ lý viết và đứng tên, tách khỏi bài của
     tác giả. Tên collection có gạch nối cho khớp với `section` và
     với thư mục, nên trong template phải gọi bằng ngoặc vuông:
     collections["gems-space"], chứ collections.gems-space sẽ bị
     Nunjucks hiểu thành một phép trừ. */
  eleventyConfig.addCollection("gems-space", (api) =>
    api.getFilteredByGlob("content/gems-space/*.md").sort((a, b) => b.date - a.date)
  );

  /* GEMs — tài liệu, KHÔNG phải bài viết.
     Quét cả thư mục con: tầng của mục lục và tầng của đường dẫn đều
     do vị trí tệp quyết định. Thứ tự đọc thì theo nhóm trước, rồi
     tới `order` trong front matter — không theo ngày. */
  eleventyConfig.addCollection("gems", (api) => {
    const gi = (d) => {
      const i = gemsGroups.findIndex((g) => g.key === d.data.group);
      return i < 0 ? gemsGroups.length : i;   // nhóm lạ thì xếp cuối
    };
    return api
      .getFilteredByGlob("content/gems/**/*.md")
      .sort((a, b) => gi(a) - gi(b) || (a.data.order || 0) - (b.data.order || 0));
  });

  /* Bản chụp README giữ nguyên các liên kết tương đối của repo —
     LICENSE, src/..., CONTEXT.md. Trên site chúng trỏ vào chính
     site và cho ra 404. Lọc này đưa chúng về đúng repo. Chỉ đụng
     tới liên kết KHÔNG có lược đồ, không bắt đầu bằng / hoặc #. */
  eleventyConfig.addFilter("repoLinks", function (html, repo) {
    if (!repo) return html;
    /* GitHub đọc /blob/HEAD/; Hugging Face chỉ có nhánh main. */
    const root = String(repo).replace(/\/+$/, "");
    const base = root + (root.includes("huggingface.co") ? "/blob/main/" : "/blob/HEAD/");
    return String(html).replace(
      /href="(?!https?:|mailto:|#|\/)([^"]+)"/g,
      (m, path) => `href="${base}${path}"`
    );
  });

  /* Bản Hugging Face của một tài liệu GEMs. `source:` của trang trỏ
     vào GitHub ({github}/blob/HEAD/<path>); nguồn nào trong manifest
     khai `huggingface` thì cùng path ấy nằm ở {huggingface}/blob/main/.
     Suy ra lúc build, nên thêm nguồn không cần chép lại các trang. */
  const gemsSources = require("./scripts/gems-manifest.json").sources;
  eleventyConfig.addFilter("gemsMirror", function (source) {
    for (const s of gemsSources) {
      if (!s.huggingface) continue;
      const prefix = s.github.replace(/\/+$/, "") + "/blob/HEAD/";
      if (String(source || "").startsWith(prefix))
        return s.huggingface.replace(/\/+$/, "") + "/blob/main/" + source.slice(prefix.length);
    }
    return "";
  });

  /* Hai bộ lọc phục vụ mục lục đệ quy. docPath là đường dẫn tương
     đối trong content/gems, ví dụ "hardware/actuation". */
  eleventyConfig.addFilter("gemsParent", (p) => {
    const s = String(p || "").split("/");
    s.pop();
    return s.join("/");
  });
  eleventyConfig.addFilter("gemsDepth", (p) =>
    String(p || "").split("/").length
  );

  // --- Ngày hiển thị: 16 Aug 2026 ---
  eleventyConfig.addFilter("readableDate", (d) =>
    new Date(d).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    })
  );
  eleventyConfig.addFilter("isoDate", (d) => new Date(d).toISOString());

  return {
    dir: {
      input: ".",
      output: "_site",
      includes: "_includes",
      data: "_data",
    },
    markdownTemplateEngine: "njk",
    htmlTemplateEngine: "njk",
  };
};
