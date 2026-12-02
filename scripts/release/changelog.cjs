// Version headings: ## [1.2.3] or ## [1.2.3] - YYYY-MM-DD.
function releaseChanges(markdown, version) {
  const sections = [...markdown.matchAll(/^##[ \t]+(.+)\r?$/gm)];
  const matches = sections.filter((section) => {
    const heading = section[1].trim();
    return heading === `[${version}]` || heading.startsWith(`[${version}] - `);
  });
  if (matches.length !== 1)
    throw new Error(`CHANGELOG.md must contain exactly one ## [${version}] section`);
  const section = matches[0];
  const next = sections[sections.indexOf(section) + 1];
  const changes = markdown
    .slice(section.index + section[0].length, next?.index)
    .replace(/<!--[\s\S]*?-->/g, '')
    .trim();
  if (!changes || !/^[-*][ \t]+\S/m.test(changes))
    throw new Error(`CHANGELOG.md section [${version}] must include release changes`);
  return changes;
}

module.exports = { releaseChanges };
