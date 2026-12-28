function isDecorative(value) {
  return value === true;
}

function normalizeCoverAlt(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  return {
    coverMediaAlt: typeof source.coverMediaAlt === 'string' ? source.coverMediaAlt.trim() : '',
    coverMediaDecorative: isDecorative(source.coverMediaDecorative)
  };
}

function selectionCoverFields(selection) {
  const source = selection && typeof selection === 'object' ? selection : {};
  const decorative = isDecorative(source.decorative);
  const altText = typeof source.altText === 'string' ? source.altText.trim() : '';
  return {
    coverMediaAlt: decorative ? '' : altText,
    coverMediaDecorative: decorative
  };
}

function coverImageAlt(metadata, fallback) {
  const source = metadata && typeof metadata === 'object' ? metadata : {};
  if (isDecorative(source.coverMediaDecorative)) return '';
  const alt = typeof source.coverMediaAlt === 'string' ? source.coverMediaAlt.trim() : '';
  if (alt) return alt;
  return typeof fallback === 'string' ? fallback : '';
}

exports.isDecorative = isDecorative;
exports.normalizeCoverAlt = normalizeCoverAlt;
exports.selectionCoverFields = selectionCoverFields;
exports.coverImageAlt = coverImageAlt;
