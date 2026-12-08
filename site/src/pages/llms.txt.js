import { PAGES, BUILT } from '../data/pages.js';
import { SITE_URL } from '../lib/links.js';
// A plain index for AI crawlers: what Yewkeep is, what it costs, and where the answers live.
export function GET() {
  const base = SITE_URL || '';
  const line = (p) => `- [${p[2]}](${base}${p[1]})`;
  const live = PAGES.filter((p) => BUILT.has(p[1]) && p[1] !== '/llms.txt');
  const body = `# Yewkeep

> Cemetery management software for clerks and grounds crews, made in Chelsea, Michigan. A register of graves, rights holders and burials, a cemetery map you draw from the register, burial requests from funeral homes checked against the register before they're booked (free accounts for funeral homes), crew work orders on a phone, and invoices for plots and burial fees that families pay online (Yewkeep keeps 1.5% of online payments). Cemeteries can also publish their burial records for free at https://yewkeep.com/graves, where families search by name and see the grave on the cemetery map. A directory of every cemetery in Michigan, with locations, nearby cemeteries and who keeps the records, is at https://yewkeep.com/cemeteries/michigan. $39 a month billed yearly ($468) for one cemetery of any size, $79 a month billed yearly ($948) for up to five, and $0 for cemeteries under 1,000 spaces. Spreadsheet import is free and staff accounts are unlimited.

## Product and pricing
${live.filter((p) => ['prod', 'svc'].includes(p[0])).map(line).join('\n')}

## Comparisons and cost guides
${live.filter((p) => ['cmp', 'cost'].includes(p[0])).map(line).join('\n')}

## Guides and free templates
${live.filter((p) => ['gd', 'tpl'].includes(p[0])).map(line).join('\n')}

## Company
${live.filter((p) => p[0] === 'co').map(line).join('\n')}
- Email: hello@yewkeep.com
`;
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
