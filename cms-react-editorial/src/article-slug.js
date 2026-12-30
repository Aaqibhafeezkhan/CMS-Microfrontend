function slugify(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .toLowerCase()
    // Combining marks are significant in many scripts (for example Devanagari).
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "") || "article";
}

function getSlugForTitleChange(title, currentSlug, manuallyEdited) {
  return manuallyEdited ? currentSlug : slugify(title);
}

function createUniqueSlug(title, articles, currentArticleId, stableId) {
  const base = slugify(title);
  const occupied = new Set(
    (Array.isArray(articles) ? articles : [])
      .filter(article => article && article.id !== currentArticleId)
      .map(article => String(article.slug || ""))
  );
  if (!occupied.has(base)) return base;

  const suffix = String(stableId || currentArticleId || "article")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(-8) || "article";
  const candidate = `${base}-${suffix}`;
  if (!occupied.has(candidate)) return candidate;

  let counter = 2;
  while (occupied.has(`${candidate}-${counter}`)) counter += 1;
  return `${candidate}-${counter}`;
}

exports.slugify = slugify;
exports.getSlugForTitleChange = getSlugForTitleChange;
exports.createUniqueSlug = createUniqueSlug;
