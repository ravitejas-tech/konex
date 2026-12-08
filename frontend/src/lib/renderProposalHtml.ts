import type { ThobProposalData } from '../types/thob_proposal';
import {
  TOP_BANNER_B64,
  LOGO_B64,
  BOTTOM_WEDGE_B64,
  DEFAULT_SIGNATURE_B64,
  DEFAULT_STAMP_B64,
} from './proposalAssets';
import { renderInlineLinks, stripInlineLinks } from './inlineLinks';

const PROPOSAL_PREVIEW_SCRIPT = `<script>
  document.addEventListener('click', function(e) {
    if (e.target && e.target.closest('a')) return;
    var page = e.target && e.target.closest('[data-section]');
    if (page) {
      var section = page.getAttribute('data-section');
      if (section) {
        window.parent.postMessage({ type: 'THOB_PDF_SECTION_CLICK', section: section }, '*');
      }
    }
  });

  window.addEventListener('message', function(e) {
    if (e.data && e.data.type === 'SCROLL_TO_SECTION') {
      var el = document.getElementById(e.data.sectionId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        el.classList.remove('pdf-section-highlight');
        void el.offsetWidth;
        el.classList.add('pdf-section-highlight');
        setTimeout(function() {
          el.classList.remove('pdf-section-highlight');
        }, 2200);
      }
    }
  });
</script>`;

export function renderProposalHtml(
  data: ThobProposalData,
  options: { interactive?: boolean } = {},
): string {
  const includeInteractions = options.interactive ?? true;
  const currency = data.commercial_and_timeline?.currency_symbol || '₹';
  const fmt = (n: number) => Math.round(n || 0).toLocaleString('en-IN');

  const formatDisplayDate = (val?: string): string => {
    if (!val) return 'Oct 8, 2026';
    const str = String(val).trim();
    if (/^[A-Za-z]{3}\s+\d{1,2},\s+\d{4}$/.test(str)) {
      return str;
    }
    const ddmmyyyy = str.match(/^(\d{1,2})[\/\.-](\d{1,2})[\/\.-](\d{4})$/);
    if (ddmmyyyy) {
      const d = parseInt(ddmmyyyy[1], 10);
      const m = parseInt(ddmmyyyy[2], 10) - 1;
      const y = parseInt(ddmmyyyy[3], 10);
      const dateObj = new Date(y, m, d);
      if (!isNaN(dateObj.getTime())) {
        return dateObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
      }
    }
    const isoMatch = str.match(/^(\d{4})[\/\.-](\d{1,2})[\/\.-](\d{1,2})$/);
    if (isoMatch) {
      const y = parseInt(isoMatch[1], 10);
      const m = parseInt(isoMatch[2], 10) - 1;
      const d = parseInt(isoMatch[3], 10);
      const dateObj = new Date(y, m, d);
      if (!isNaN(dateObj.getTime())) {
        return dateObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
      }
    }
    const parsed = new Date(str);
    if (!isNaN(parsed.getTime())) {
      return parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    }
    return str;
  };

  const formatItemLinks = (text: string) => {
    let res = renderInlineLinks(escapeHtml(text));
    res = res.replace(
      /\bWalk Plan\b/g,
      '<strong>Walk Plan</strong>'
    );
    return res;
  };

  const estimateTextLines = (text: string, charsPerLine: number = 80): number => {
    if (!text) return 1;
    let lines = 0;
    for (const paragraph of stripInlineLinks(text).split('\n')) {
      lines += Math.max(1, Math.ceil(paragraph.length / charsPerLine));
    }
    return lines;
  };

  const renderDeliverable = (deliv: any) => {
    const itemsHtml = deliv.items && deliv.items.length > 0
      ? `<ul class="square-list">${deliv.items.map((it: string) => `<li>${formatItemLinks(it)}</li>`).join('')}</ul>`
      : '';
    return `
      <li>
        <u>${escapeHtml(deliv.category)}</u>${deliv.description ? `: ${formatItemLinks(deliv.description)}` : ''}
        ${itemsHtml}
      </li>
    `;
  };

  const sow = data.scope_of_work || {};
  const objectiveLines = estimateTextLines(sow.objective || '', 90);
  const objHeight = 25 + objectiveLines * 14;

  const deliverables = sow.primary_deliverables || [];
  const delivHeights = deliverables.map((d: any) => {
    const descLines = d.description ? estimateTextLines(d.description, 90) : 0;
    const itemsLines = (d.items || []).reduce((acc: number, it: string) => acc + estimateTextLines(it, 80) * 14 + 2, 0);
    return 18 + descLines * 14 + itemsLines;
  });

  const fabricHeight = sow.fabric_scanning ? 25 + estimateTextLines(sow.fabric_scanning, 90) * 14 : 0;
  const builderHeight = sow.builder_platform_access ? 25 + estimateTextLines(sow.builder_platform_access, 90) * 14 : 0;
  const platformSupport = sow.platform_support || [];
  const supportHeight = platformSupport.length > 0
    ? 40 + platformSupport.reduce((acc: number, s: string) => acc + estimateTextLines(s, 90) * 14 + 2, 0)
    : 0;
  const disclaimerHeight = sow.content_disclaimer ? 20 + estimateTextLines(sow.content_disclaimer, 90) * 14 : 0;

  const totalDelivHeight = delivHeights.reduce((a: number, b: number) => a + b, 0);
  const totalSowHeight = 45 + objHeight + totalDelivHeight + fabricHeight + builderHeight + supportHeight + disclaimerHeight;

  let sowPagesHtml = '';
  let sowPageCount = 1;

  if (totalSowHeight <= 650) {
    sowPagesHtml = `
<!-- PAGE 5: DYNAMIC SCOPE OF WORK -->
<div class="pdf-page" id="pdf-section-scope" data-section="scope" title="Scope of Work (Click to edit)">
  <div class="page-top-rule"></div>

  <h2 class="section-title">Scope of Work</h2>
  <p>The following points shall be considered while developing the project for <strong>${escapeHtml(data.proposal_for)}</strong>.</p>

  <div class="keep-together">
    <h3 class="sub-title">Project Overview</h3>
    <ul>
      <li><strong>Objective:</strong> ${formatItemLinks(sow.objective || '')}</li>
      <li><strong>Primary Deliverables:</strong>
        <ul class="nested-list">
          ${deliverables.map((d: any) => renderDeliverable(d)).join('')}
        </ul>
      </li>
    </ul>
  </div>

  ${sow.fabric_scanning ? `
    <div class="keep-together">
      <h4 class="minor-title-gray">Fabric Scanning / Asset Digitization:</h4>
      <ul>
        <li>${formatItemLinks(sow.fabric_scanning)}</li>
      </ul>
    </div>
  ` : ''}

  ${sow.builder_platform_access ? `
    <div class="keep-together">
      <h4 class="minor-title">Builder Platform Access:</h4>
      <ul>
        <li>${formatItemLinks(sow.builder_platform_access)}</li>
      </ul>
    </div>
  ` : ''}

  ${platformSupport.length > 0 ? `
    <div class="keep-together">
      <h4 class="minor-title">Platform Support:</h4>
      <p>As a part of Design and Project, which is an Ad-Hoc to the Plan subscribed, the thob team will provide the following services;</p>
      <ul>
        ${platformSupport.map((supp: string) => `<li>${formatItemLinks(supp)}</li>`).join('')}
      </ul>
    </div>
  ` : ''}

  ${sow.content_disclaimer ? `
    <p style="font-size: 10pt; margin-top: 10pt;">
      ${formatItemLinks(sow.content_disclaimer)}
    </p>
  ` : ''}

  <div class="page-number">5</div>
  <img src="${BOTTOM_WEDGE_B64}" alt="Footer Banner" class="page-footer-wedge" />
</div>
`;
  } else {
    sowPageCount = 2;
    const p5Deliverables: any[] = [];
    const p6Deliverables: any[] = [];
    let p5Height = 55 + objHeight;

    for (let i = 0; i < deliverables.length; i++) {
      if (p5Height + delivHeights[i] < 580 || p5Deliverables.length === 0) {
        p5Deliverables.push(deliverables[i]);
        p5Height += delivHeights[i];
      } else {
        p6Deliverables.push(deliverables[i]);
      }
    }

    sowPagesHtml = `
<!-- PAGE 5: DYNAMIC SCOPE OF WORK (PART 1) -->
<div class="pdf-page" id="pdf-section-scope" data-section="scope" title="Scope of Work (Click to edit)">
  <div class="page-top-rule"></div>

  <h2 class="section-title">Scope of Work</h2>
  <p>The following points shall be considered while developing the project for <strong>${escapeHtml(data.proposal_for)}</strong>.</p>

  <div class="keep-together">
    <h3 class="sub-title">Project Overview</h3>
    <ul>
      <li><strong>Objective:</strong> ${formatItemLinks(sow.objective || '')}</li>
      <li><strong>Primary Deliverables:</strong>
        <ul class="nested-list">
          ${p5Deliverables.map((d: any) => renderDeliverable(d)).join('')}
        </ul>
      </li>
    </ul>
  </div>

  <div class="page-number">5</div>
  <img src="${BOTTOM_WEDGE_B64}" alt="Footer Banner" class="page-footer-wedge" />
</div>

<!-- PAGE 6: DYNAMIC SCOPE OF WORK (PART 2 - CONTINUED) -->
<div class="pdf-page" data-section="scope" title="Scope of Work (Click to edit)">
  <div class="page-top-rule"></div>

  <h2 class="section-title">Scope of Work (Continued)</h2>

  ${p6Deliverables.length > 0 ? `
    <div class="keep-together">
      <h3 class="sub-title">Deliverables (Continued)</h3>
      <ul style="list-style-type: none; padding-left: 0;">
        ${p6Deliverables.map((d: any) => renderDeliverable(d)).join('')}
      </ul>
    </div>
  ` : ''}

  ${sow.fabric_scanning ? `
    <div class="keep-together">
      <h4 class="minor-title-gray">Fabric Scanning / Asset Digitization:</h4>
      <ul>
        <li>${formatItemLinks(sow.fabric_scanning)}</li>
      </ul>
    </div>
  ` : ''}

  ${sow.builder_platform_access ? `
    <div class="keep-together">
      <h4 class="minor-title">Builder Platform Access:</h4>
      <ul>
        <li>${formatItemLinks(sow.builder_platform_access)}</li>
      </ul>
    </div>
  ` : ''}

  ${platformSupport.length > 0 ? `
    <div class="keep-together">
      <h4 class="minor-title">Platform Support:</h4>
      <p>As a part of Design and Project, which is an Ad-Hoc to the Plan subscribed, the thob team will provide the following services;</p>
      <ul>
        ${platformSupport.map((supp: string) => `<li>${formatItemLinks(supp)}</li>`).join('')}
      </ul>
    </div>
  ` : ''}

  ${sow.content_disclaimer ? `
    <p style="font-size: 10pt; margin-top: 10pt;">
      ${formatItemLinks(sow.content_disclaimer)}
    </p>
  ` : ''}

  <div class="page-number">6</div>
  <img src="${BOTTOM_WEDGE_B64}" alt="Footer Banner" class="page-footer-wedge" />
</div>
`;
  }

  const pCommercials1 = 5 + sowPageCount;
  const pCommercials2 = pCommercials1 + 1;
  const pBilling = pCommercials2 + 1;
  const pTerms1 = pBilling + 1;
  const pTerms2 = pTerms1 + 1;
  const pTerms3 = pTerms2 + 1;
  const pTerms4 = pTerms3 + 1;
  const pSignatures = pTerms4 + 1;

  const timelinesHtml = (data.commercial_and_timeline?.timelines || [])
    .map(
      (t) => `
      <tr>
        <td class="text-center font-bold">${escapeHtml(t.category)}</td>
        <td class="text-center">${escapeHtml(t.items || '')}</td>
        <td class="text-center">${escapeHtml(t.duration || t.hours || '')}</td>
      </tr>
    `
    )
    .join('');

  const timelineNoteHtml = data.commercial_and_timeline?.timeline_note
    ? `<p class="timeline-note no-indent" style="font-size: 10pt; font-style: italic; color: #4B5563; margin-top: 4pt; margin-bottom: 8pt; text-indent: 0;">${escapeHtml(data.commercial_and_timeline.timeline_note)}</p>`
    : '';

  const monthlyItemsHtml = (data.commercial_and_timeline?.monthly_pricing?.items || [])
    .map(
      (it) => `
      <tr>
        <td class="text-center">${escapeHtml(it.item)}</td>
        <td class="text-center">${currency} ${fmt(it.unit_cost)}</td>
        <td class="text-center">${it.months}</td>
        <td class="text-center">${currency} ${fmt(it.total)}</td>
      </tr>
    `
    )
    .join('');

  const oneTimeItemsHtml = (data.commercial_and_timeline?.one_time_pricing?.items || [])
    .map(
      (it) => `
      <tr>
        <td class="text-center">${escapeHtml(it.item)}</td>
        <td class="text-center">${currency} ${fmt(it.unit_cost)}</td>
        <td class="text-center">${it.units}</td>
        <td class="text-center">${currency} ${fmt(it.total)}</td>
      </tr>
    `
    )
    .join('');

  const projectDuration = data.commercial_and_timeline?.project_duration || '30 to 45 days';
  const keyPointsHtml = (data.commercial_and_timeline?.key_points || [])
    .map((kp) => `<li>${escapeHtml(kp).replace(/30 to 45 days/g, escapeHtml(projectDuration))}</li>`)
    .join('');

  const commercialTermsHtml = (data.commercial_and_timeline?.commercial_terms || [])
    .map((term) => `<li>${escapeHtml(term)}</li>`)
    .join('');

  const billingSections = (data.billing_schedule?.sections && data.billing_schedule.sections.length > 0)
    ? data.billing_schedule.sections
    : [
        {
          title: 'Project Initializing:',
          items: data.billing_schedule?.project_initializing || [],
        },
        {
          title: 'Payment Frequency:',
          items: data.billing_schedule?.payment_frequency || [],
        },
        {
          title: 'Advance Payment Scheduling:',
          description: data.billing_schedule?.advance_payment_terms || '',
        },
        {
          title: 'Billing Payment',
          items: data.billing_schedule?.billing_payment_terms || [],
        },
        {
          title: 'Third-Party Payment:',
          description: data.billing_schedule?.third_party_terms?.intro || '',
          items: data.billing_schedule?.third_party_terms?.options || [],
          note: data.billing_schedule?.third_party_terms?.note || '',
        },
        {
          title: 'Payment information:',
          description: data.billing_schedule?.payment_information || '',
        },
      ];

  const billingSectionsHtml = billingSections.map((sec) => `
  <div class="keep-together">
    <h3 class="sub-title">${escapeHtml(sec.title)}</h3>
    ${sec.description ? `<p>${escapeHtml(sec.description)}</p>` : ''}
    ${sec.items && sec.items.length > 0 ? `
    <ul>
      ${sec.items.map((it) => `<li>${escapeHtml(it)}</li>`).join('')}
    </ul>` : ''}
    ${sec.note ? `<p style="font-size: 10pt; font-style: italic; color: #4B5563;">${escapeHtml(sec.note)}</p>` : ''}
  </div>
`).join('');

  const executiveSig = escapeHtml(data.signature_url || DEFAULT_SIGNATURE_B64);
  const companySeal = escapeHtml(data.stamp_url || DEFAULT_STAMP_B64);

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>Proposal - ${escapeHtml(data.proposal_for)}</title>
<style>
  ${includeInteractions ? "@import url('https://fonts.googleapis.com/css2?family=Raleway:wght@400;600;700&display=swap');" : ''}

  @page {
    size: letter portrait;
    margin: 0;
  }

  *, *::before, *::after {
    box-sizing: border-box;
  }

  body, .pdf-page, p, li, td, th, span, div, h1, h2, h3, h4, h5, h6, a, u, strong {
    overflow-wrap: anywhere;
    word-break: break-word;
    max-width: 100%;
  }

  body {
    margin: 0;
    padding: 30px 10px;
    background-color: #262626;
    font-family: Arial, "Helvetica Neue", Helvetica, sans-serif;
    color: #000000;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 30px;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }

  .pdf-page {
    background: #FFFFFF;
    width: 8.5in;
    min-height: 11in;
    height: 11in;
    position: relative;
    padding: 22pt 44pt 32pt 44pt;
    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.4);
    overflow: hidden;
  }

  .pdf-page.cover-page {
    padding: 0;
  }

  /* Typography matching original PDF */
  h1.section-title, h2.section-title {
    font-family: 'Raleway', Arial, sans-serif;
    font-size: 18pt;
    font-weight: 600;
    color: #FF7232;
    margin-top: 12pt;
    margin-bottom: 6pt;
    letter-spacing: -0.2px;
  }

  h3.sub-title {
    font-family: Arial, sans-serif;
    font-size: 16pt;
    font-weight: normal;
    color: #000000;
    margin-top: 12pt;
    margin-bottom: 6pt;
  }

  h4.minor-title {
    font-family: Arial, sans-serif;
    font-size: 14pt;
    font-weight: normal;
    color: #434343;
    margin-top: 12pt;
    margin-bottom: 4pt;
  }

  h4.minor-title-gray {
    font-family: Arial, sans-serif;
    font-size: 12pt;
    font-weight: normal;
    color: #666666;
    margin-top: 10pt;
    margin-bottom: 4pt;
  }

  p {
    font-family: Arial, sans-serif;
    font-size: 11pt;
    line-height: 1.35;
    margin-top: 0;
    margin-bottom: 6pt;
    color: #000000;
    text-align: justify;
    text-indent: 18pt;
  }

  .no-indent, .cover-body p, table p, .signature-box p, ul p, .definition-block p, .timeline-note,
  p[style*="margin-left"] {
    text-indent: 0 !important;
  }

  /* Hanging indent: marker sits in a fixed column, wrapped lines align with the text */
  p.lettered[style] {
    padding-left: 20pt;
    text-indent: -20pt !important;
  }

  p.lettered > strong:first-child {
    display: inline-block;
    width: 20pt;
    text-indent: 0;
  }

  ul {
    margin-top: 4pt;
    margin-bottom: 6pt;
    margin-left: 0;
    margin-right: 0;
    padding-left: 32pt;
    padding-inline-start: 32pt;
  }

  li {
    font-family: Arial, sans-serif;
    font-size: 11pt;
    line-height: 1.35;
    margin-bottom: 3.5pt;
    color: #000000;
    text-align: justify;
  }

  ul.disc-list {
    list-style-type: disc;
  }

  ul.nested-list {
    list-style-type: circle;
    padding-left: 18pt;
    margin-top: 3pt;
    margin-bottom: 3pt;
  }

  ul.square-list {
    list-style-type: square;
    padding-left: 18pt;
    margin-top: 2pt;
    margin-bottom: 2pt;
  }

  a {
    color: #1155CC;
    text-decoration: underline;
  }

  .page-top-rule {
    border-top: 1px solid #777777;
    margin-bottom: 14pt;
  }

  .keep-together {
    page-break-inside: avoid;
    break-inside: avoid;
  }

  /* Data Tables */
  table.data-table {
    width: 100%;
    table-layout: fixed;
    border-collapse: collapse;
    margin-top: 6pt;
    margin-bottom: 10pt;
    font-family: Arial, sans-serif;
    font-size: 11pt;
  }

  table.data-table th, table.data-table td {
    border: 1px solid #000000;
    padding: 5pt 7pt;
    color: #000000;
  }

  table.data-table th {
    background-color: #CCCCCC;
    font-weight: bold;
    text-align: left;
  }

  table.data-table td.text-center { text-align: center; }
  table.data-table td.text-right { text-align: right; }
  table.data-table td.font-bold { font-weight: bold; }
  table.data-table tr.total-row td { background-color: #D9D9D9; }
  table.data-table tr.discount-row td { background-color: #EFEFEF; }

  /* Cover elements */
  .cover-top-banner {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 50pt;
    object-fit: fill;
    display: block;
  }

  .cover-body {
    padding: 60pt 44pt 24pt 44pt;
    height: 100%;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }

  .cover-logo-wrapper {
    text-align: center;
    margin-top: 35pt;
  }

  .cover-logo-img {
    width: 116pt;
    height: auto;
    display: inline-block;
  }

  .cover-logo-subtext {
    font-family: Arial, sans-serif;
    font-size: 10pt;
    font-weight: bold;
    color: #000000;
    text-align: center;
    margin-top: 6pt;
    margin-bottom: 40pt;
  }

  .cover-company-name {
    font-family: Arial, sans-serif;
    font-size: 26pt;
    font-weight: normal;
    color: #000000;
    margin-bottom: 6pt;
    text-align: center;
  }

  .cover-proposal-subtitle {
    font-family: Arial, sans-serif;
    font-size: 10pt;
    font-style: italic;
    color: #000000;
    text-align: center;
    margin-bottom: 95pt;
  }

  .cover-project-title {
    font-family: Arial, sans-serif;
    font-size: 26pt;
    font-weight: normal;
    color: #000000;
    margin-bottom: 14pt;
    text-align: left;
  }

  .cover-table {
    width: 100%;
    border-collapse: collapse;
    font-family: Arial, sans-serif;
    font-size: 11pt;
    border: 1px solid #D1D5DB;
    margin-bottom: 50pt;
  }

  .cover-table td {
    border: 1px solid #D1D5DB;
    padding: 7.5pt 10pt;
    color: #000000;
  }

  .cover-table td.label-cell {
    font-weight: bold;
    font-style: normal;
    width: 26%;
  }

  .cover-table td.value-cell {
    font-style: italic;
    font-weight: normal;
  }

  /* Running Footer */
  .cover-footer-line {
    border-top: 1px solid #B0B0B0;
    margin-bottom: 5pt;
  }

  .cover-footer-text {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-family: Arial, sans-serif;
    font-size: 11pt;
    color: #000000;
  }

  .page-number {
    position: absolute;
    bottom: 22pt;
    right: 44pt;
    font-family: Arial, sans-serif;
    font-size: 11pt;
    color: #000000;
  }

  .page-footer-wedge {
    position: absolute;
    bottom: 0;
    left: 0;
    width: 100%;
    height: 17pt;
    display: block;
    object-fit: fill;
  }

  /* Signatures */
  .signature-grid {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    margin-top: 30pt;
    padding: 10pt 0;
  }

  .signature-box {
    width: 44%;
    position: relative;
  }

  .signature-line {
    border-bottom: 1px solid #000000;
    margin-bottom: 6pt;
    min-height: 52pt;
    display: flex;
    align-items: flex-end;
  }

  .signature-title {
    font-family: Arial, sans-serif;
    font-size: 11pt;
    color: #000000;
  }

  .signature-img {
    max-height: 55pt;
    max-width: 180pt;
    object-fit: contain;
    margin-bottom: -4pt;
  }

  .stamp-img {
    position: absolute;
    right: -20pt;
    bottom: 2pt;
    max-height: 85pt;
    max-width: 85pt;
    object-fit: contain;
    opacity: 0.88;
    pointer-events: none;
  }

  /* Interactive Section Linking (Sync with Editor Tabs) */
  .pdf-page[data-section] {
    cursor: pointer;
    transition: outline 0.15s ease, box-shadow 0.2s ease;
  }

  .pdf-page[data-section]:hover {
    outline: 2px dashed rgba(255, 114, 50, 0.45);
    outline-offset: -2px;
  }

  .pdf-section-highlight {
    outline: 3px solid #FF7232 !important;
    outline-offset: -3px;
    box-shadow: 0 0 35px rgba(255, 114, 50, 0.4) !important;
  }

  @media print {
    body {
      display: block;
      padding: 0;
      background: #FFFFFF;
    }
    .pdf-page {
      box-shadow: none;
      break-after: page;
      break-inside: avoid;
    }
    .pdf-page:last-of-type {
      break-after: auto;
    }
    .pdf-page[data-section] {
      cursor: default;
      outline: none !important;
    }
    .pdf-page[data-section]:hover {
      outline: none !important;
    }
    .pdf-section-highlight {
      outline: none !important;
      box-shadow: none !important;
    }
  }
</style>
</head>
<body>

<!-- PAGE 1: COVER -->
<div class="pdf-page cover-page" id="pdf-section-meta" data-section="meta" title="Cover &amp; Parties (Click to edit)">
  <img src="${TOP_BANNER_B64}" alt="Header Banner" class="cover-top-banner" />

  <div class="cover-body">
    <div>
      <div class="cover-logo-wrapper">
        <img src="${LOGO_B64}" alt="thob." class="cover-logo-img" />
      </div>
      <div class="cover-logo-subtext">thob 3D studios private limited</div>

      <div class="cover-company-name">${escapeHtml(data.proposal_for)}</div>
      <div class="cover-proposal-subtitle">Proposal and Quotation for 3D Customisation</div>
    </div>

    <div>
      <div class="cover-project-title">Project Proposal</div>
      <table class="cover-table">
        <tr>
          <td class="label-cell">Prepared for:</td>
          <td class="value-cell">${escapeHtml(data.client_contact_person || data.proposal_for)}</td>
        </tr>
        <tr>
          <td class="label-cell">Prepared by:</td>
          <td class="value-cell">thob 3D studios private limited</td>
        </tr>
        <tr>
          <td class="label-cell">Date:</td>
          <td class="value-cell">${escapeHtml(formatDisplayDate(data.date))}</td>
        </tr>
        <tr>
          <td class="label-cell">Proposal Number:</td>
          <td class="value-cell">${escapeHtml(data.proposal_number)}</td>
        </tr>
        ${data.version_label ? `
        <tr>
          <td class="label-cell">Version:</td>
          <td class="value-cell">${escapeHtml(data.version_label)}</td>
        </tr>` : ''}
      </table>

      <div>
        <div class="cover-footer-line"></div>
        <div class="cover-footer-text">
          <div>
            <strong>email ID:</strong> <em>support@thob.studio</em> | <strong>contact number:</strong> +91 91 7575 0165 | <strong>website:</strong> <a href="https://thob.studio" style="color: #1155cc; text-decoration: underline; font-style: italic;">thob.studio</a>
          </div>
          <div>1</div>
        </div>
      </div>
    </div>
  </div>
</div>

<!-- PAGE 2: PROPOSAL, DEFINITIONS, SERVICES -->
<div class="pdf-page" id="pdf-section-meta-definitions" data-section="meta" title="Cover &amp; Parties (Click to edit)">
  <div class="page-top-rule"></div>

  <h2 class="section-title">Proposal</h2>
  <p>
    Thank you for allowing <strong>the house of bespoke (<span style="color: #FF7232; font-weight: bold;">thob</span>) private limited</strong> to provide you with a quotation for your brand <strong>${escapeHtml(data.proposal_for)}</strong>, to develop a 3D Creative Experience using The Builder Platform; with the assets and information provided by the client while managing all the associated records. As <span style="color: #FF7232; font-weight: bold;">thob</span>, our solutions are focused on delivering end-to-end technical consulting, complete product development, and a SaaS platform for 3D visualization and customization. We look forward to working with you and showing you the real power of app features and thus, the growth of your business.
  </p>

  <h2 class="section-title">Definitions</h2>
  <p>The terms of this proposal are <em>valid for up to thirty days</em> after being presented.</p>
  <p>This Contract is entered by and between;</p>
  <div class="definition-block" style="text-align: center; margin: 12pt 0; text-indent: 0; line-height: 1.45;">
    <u style="font-weight: bold;">thob 3D Studios Private Limited</u><br>
    whose place of address is <em>Olympia Business House, Pune</em>,<br>
    hereinafter shall be referred to as “Company”.<br>
    <br>
    <strong style="font-weight: bold;">AND</strong><br>
    <br>
    <u style="font-weight: bold;">${escapeHtml(data.proposal_for)},</u><br>
    represented by ${escapeHtml(data.client_contact_person || 'Mr. Contact Person')}, whose principal place of address is at<br>
    <em>${escapeHtml(data.client_city || 'City')}</em>, hereinafter referred to as “Client”.
  </div>

  <h2 class="section-title">Project Name</h2>
  <p class="no-indent" style="font-weight: normal; margin-bottom: 4pt;">${escapeHtml(data.proposal_for)} (${escapeHtml(data.proposal_number)})</p>
  <p>
    The Company will leverage its proprietary web engine to create a tailored 3D tool or widget, or an independent creative experience, specifically designed to meet the client's requirements. This tool will be integrated and deployed on a domain and hosting platform selected or provided by the client, if and thus required. The entire process of page development will be meticulously conducted in alignment with the agreements established between the Client and The Company. Detailed specifications of the project's scope and the agreed-upon commercial terms between the Client and the Company are outlined in the subsequent sections.
  </p>

  <h2 class="section-title">Services</h2>
  <p>
    The Company shall offer and/or perform one or more or all of the services under the agreement. The services are utilized based on the commercial model and scope of work defined between the two parties. The solutions and services offered by the company are categorized either as Product Development, Technical Consulting, Business Development Consulting, 3D Page Building, and/or Technical Development. The following information gives an overview of the workflow process followed during the project lifecycle.
  </p>

  <div class="page-number">2</div>
  <img src="${BOTTOM_WEDGE_B64}" alt="Footer Banner" class="page-footer-wedge" />
</div>

<!-- PAGE 3: PLATFORM & CONSULTING -->
<div class="pdf-page">
  <div class="page-top-rule"></div>

  <h2 class="section-title">thob 3D Studio Platform</h2>
  <p>The following particulars shall be covered for product deployment as per the agreement;</p>
  <ul>
    <li><strong>3D Content:</strong> Under the SOW, and as per the products decided, the 3D models required for the tool shall be provided, either from our studio library or custom development. All the 3D models are developed and optimized for the tool to provide maximum performance on the tool.</li>
    <li><strong>3D Scene and 3D Page:</strong> The 3D View Port is the space on the webpage where the users can experience and interact with all the 3D models and elements that are placed, which all comprise a 3D Scene. The 3D scene is developed as per the SOW and package, which is a 3D Page available through thob widget link.</li>
    <li><strong>3D Page UI Design and Development:</strong> The client can either request a custom UI/UX of the tool to match their brand style guidelines; or have an option to select from our studio library.</li>
    <li><strong>Tool Integration:</strong> The website or application could be built using a CMS system like WordPress, Prestashop, etc, or it could be built using your custom technical stack, our tool caters to all types of technical stack using our integration plugin or custom methods. The 3D Page is anyway available through our thob widget link or in a &lt;iframe&gt; component.</li>
    <li><strong>Texture Scanning:</strong> Our Studio has developed a proprietary process of scanning materials to provide a texture-rich, high-quality, and performant material experience on our 3D content. Visit our website to learn more about Scanner Box.</li>
    <li><strong>Testing Phase:</strong> Once the tool has been developed as per the SOW, before making it live, it shall be thoroughly tested along with the Client team to fix any bugs and issues, as per requirement.</li>
    <li><strong>Deployment and Delivery:</strong> Once all the products and their customization have been finalized and tested by the Client, based on the sign-off, we provide you a publishable link that can be integrated into any application using our integration methods mentioned above or can be integrated directly with the link.</li>
    <li><strong>Maintenance and Support:</strong> Once the product tool has been deployed for the Client, and until the Client has been subscribed to the monthly/annual plan offered by the Company, the Company will take care of the maintenance, hosting, support, and other associated activities which comes along with the chosen plan.</li>
    <li><strong>Subscription Plans:</strong> The studio provides monthly and annual plans to choose from. The plans are highly customized, and bespoke and attempt to accommodate all the undertaking that proportionates with the product packages and SOW.</li>
    <li><strong>3D Virtual Store:</strong> Our studio, <a href="https://store.thob.studio">https://store.thob.studio</a>, is a great example of how a virtual store can be developed for online shopping which adds huge value and gives a competitive advantage.</li>
  </ul>

  <h2 class="section-title">Technical Consulting</h2>
  <p>The company specializes in providing the following consulting solutions:</p>
  <ul>
    <li><strong>Problem-Solving:</strong> Whether it is an ongoing development or finished product or to be developed from scratch; we take on the challenges, problems, and issues, however big or small they may be, and we try to come up with a solution to solve not only your immediate problem and also table a long term sustainable solution.</li>
    <li><strong>Business Understanding:</strong> In our approach to not only providing the best quality, but also a well-business-driven product, we try to understand the vision and mission the business is headed by, and consult with the best solution moving forward.</li>
  </ul>

  <div class="page-number">3</div>
  <img src="${BOTTOM_WEDGE_B64}" alt="Footer Banner" class="page-footer-wedge" />
</div>

<!-- PAGE 4: CONSULTING (CONT), ECOSYSTEM, RESOURCES -->
<div class="pdf-page">
  <div class="page-top-rule"></div>

  <ul>
    <li><strong>Strategy Placements:</strong> From our point of view, we try to place our solutions in such a way that they align with the business’ marketing, sales, and growth strategy. The growth of a business is directly proportional to a well-defined scaling model of the business. Developing a well-defined growth strategy is equally important.</li>
    <li><strong>Resource Management:</strong> Time management, resource allocations, work delegation, project management, ethical balance, and workflow automation; for us, it is as important as our technical development. To create an efficient resource management module, bridging the communication gap is one of the principal aspects. Our consulting solutions are focused on such aspects which drives a more efficient and productive workflow.</li>
    <li><strong>Feedback and Transparency:</strong> We believe in being as transparent as possible between both parties so that we can give you the best feedback that suits your business goals and milestones.</li>
    <li><strong>Improvisation:</strong> In our attempt to have the best possible attitude and approach towards problems, we keep improvising our methodology along with the trends, technology, and market evolution.</li>
    <li><strong>End-to-end Development:</strong> Give us your vision, and leave it to us. We give you the final product.</li>
    <li><strong>Analytics:</strong> In our constant effort to grow, improvise, and transparency, we try to collect as much analytical data and submit reports for better engagement and problem-solving.</li>
  </ul>

  <h2 class="section-title">Ecosystem</h2>
  <p>The company has its ecosystem where we communicate, share, manage, automate, and account for all the data that goes along during the project lifecycle.</p>
  <ul>
    <li><strong>portal.bop:</strong> The tool to communicate with all the team and stakeholders of the project. All the tasks and deliverables, which are assigned to the team members involved in the project, are added to a Kanban-based project board. Managers, developers, teams, and Clients all can follow the status of the project development with clear transparency.</li>
    <li><strong>git.bop:</strong> SVN or Subversion concept aids in managing the different versions of the project code. It helps in managing the current and previous versions of the code along with source code, documentation, and files.</li>
    <li><strong>drone.bop:</strong> We position ourselves to automate as many processes as possible to decrease redundancy and eliminate human errors as possible. This tool is our CI/CD process to automate the pipeline for continuous integration and deployment.</li>
    <li><strong>accounting.bop:</strong> This is focused on managing all the financials and accounting which is directly related to the project's monetary expenses and compensation.</li>
  </ul>
  <p style="font-size: 10pt; font-style: italic; color: #4B5563;">This ecosystem is only applicable for certain plans and access is based on the agreement between the client and the team, and the defined scope.</p>

  <h2 class="section-title">Resources and Development</h2>
  <p>
    Depending on the agreement between the Client and the Company, and the pricing model that has been finalized, the Company either hires and trains a dedicated team required for the project which is managed and supervised by our senior consultants, or resources are allocated to immediately kick-off the project development.
  </p>

  <div class="page-number">4</div>
  <img src="${BOTTOM_WEDGE_B64}" alt="Footer Banner" class="page-footer-wedge" />
</div>

${sowPagesHtml}

<!-- PAGE 6: DYNAMIC COMMERCIALS AND TIMELINE -->
<div class="pdf-page" id="pdf-section-pricing" data-section="pricing" title="Commercials (Click to edit)">
  <div class="page-top-rule"></div>

  <h2 class="section-title">Commercials and Timeline</h2>
  <p>
    ${data.commercial_and_timeline?.intro_note
      ? escapeHtml(data.commercial_and_timeline.intro_note).replace(/Company Name/g, escapeHtml(data.proposal_for))
      : `The following timelines and cost specifics are for the resources that would be dedicated to <strong>${escapeHtml(data.proposal_for)}</strong>, during the project lifecycle. An account manager will be the Point of Contact for all the members of the team and the client for any sort of query being technical or consulting. The total amount would be payable to thob 3D Studios Private Limited.`}
  </p>

  <div class="keep-together">
    <h3 class="sub-title">Timelines Estimates:</h3>
    <table class="data-table">
      <thead>
        <tr>
          <th style="width: 30%;">Category</th>
          <th style="width: 35%;">Items</th>
          <th style="width: 35%;">Duration</th>
        </tr>
      </thead>
      <tbody>
        ${timelinesHtml}
      </tbody>
    </table>
    ${timelineNoteHtml}
  </div>

  <div class="keep-together">
    <h3 class="sub-title">Budget Estimates:</h3>

    <!-- ONE TIME PRICING (FIRST) -->
    <div style="font-family: Arial, sans-serif; font-size: 14pt; font-weight: bold; text-align: center; color: #434343; margin-top: 8pt; margin-bottom: 6pt; text-decoration: underline;">
      One Time Pricing
    </div>
    <table class="data-table">
      <thead>
        <tr>
          <th style="width: 32%;">Items</th>
          <th style="width: 24%;">cost / per unit</th>
          <th style="width: 20%;">No. of units</th>
          <th style="width: 24%;">Total Costing</th>
        </tr>
      </thead>
      <tbody>
        ${oneTimeItemsHtml}
        <tr class="discount-row">
          <td class="text-center" style="font-weight: bold; font-style: italic;">Discount</td>
          <td class="text-center"></td>
          <td class="text-center font-bold" style="font-style: italic;">${Math.round(data.commercial_and_timeline?.one_time_pricing?.discount_pct || 0)}%</td>
          <td class="text-center font-bold" style="font-style: italic;">${currency} ${fmt(data.commercial_and_timeline?.one_time_pricing?.discount_amount || 0)}</td>
        </tr>
        <tr class="total-row">
          <td colspan="3" class="text-right font-bold" style="font-style: italic;">Total Payable =</td>
          <td class="text-center font-bold">${currency} ${fmt(data.commercial_and_timeline?.one_time_pricing?.total_payable || 0)}</td>
        </tr>
      </tbody>
    </table>

    <!-- SUBSCRIPTION PRICING (BELOW IT) -->
    <div style="font-family: Arial, sans-serif; font-size: 14pt; font-weight: bold; text-align: center; color: #434343; margin-top: 10pt; margin-bottom: 6pt; text-decoration: underline;">
      Subscription Pricing
    </div>
    <table class="data-table">
      <thead>
        <tr>
          <th style="width: 32%;">Items</th>
          <th style="width: 24%;">Unit Costing</th>
          <th style="width: 20%;">No. of months</th>
          <th style="width: 24%;">Total Costing</th>
        </tr>
      </thead>
      <tbody>
        ${monthlyItemsHtml}
        <tr class="total-row">
          <td colspan="3" class="text-right font-bold" style="font-style: italic;">sub total =</td>
          <td class="text-center font-bold">${currency} ${fmt(data.commercial_and_timeline?.monthly_pricing?.subtotal || 0)}</td>
        </tr>
        <tr class="discount-row">
          <td colspan="3" class="text-right font-bold" style="font-style: italic;">Annual Discount ${Math.round(data.commercial_and_timeline?.monthly_pricing?.annual_discount_pct || 0)}% =</td>
          <td class="text-center font-bold" style="font-style: italic;">${currency} ${fmt(data.commercial_and_timeline?.monthly_pricing?.annual_discount_amount || 0)}</td>
        </tr>
        <tr class="total-row">
          <td colspan="3" class="text-right font-bold" style="font-style: italic;">Total Payable =</td>
          <td class="text-center font-bold">${currency} ${fmt(data.commercial_and_timeline?.monthly_pricing?.total_payable || 0)}</td>
        </tr>
      </tbody>
    </table>
  </div>

  ${data.commercial_and_timeline?.key_points?.length ? `
    <div class="keep-together" style="margin-top: 8pt;">
      <p class="no-indent" style="font-weight: bold; color: #595959; margin-bottom: 3pt;">Some Key Points to Note:</p>
      <ul class="disc-list">${keyPointsHtml}</ul>
    </div>
  ` : ''}

  <div class="page-number">${pCommercials1}</div>
  <img src="${BOTTOM_WEDGE_B64}" alt="Footer Banner" class="page-footer-wedge" />
</div>

<!-- PAGE 7: COMMERCIAL CONDITIONS -->
<div class="pdf-page" data-section="pricing" title="Commercials (Click to edit)">
  <div class="page-top-rule"></div>
  <ul>
    ${commercialTermsHtml}
  </ul>

  <div class="page-number">${pCommercials2}</div>
  <img src="${BOTTOM_WEDGE_B64}" alt="Footer Banner" class="page-footer-wedge" />
</div>

<!-- PAGE 8: DYNAMIC BILLING SCHEDULE -->
<div class="pdf-page" id="pdf-section-billing" data-section="billing" title="Billing Schedule (Click to edit)">
  <div class="page-top-rule"></div>

  <h2 class="section-title">Billing Schedule</h2>

  ${billingSectionsHtml}

  <div class="page-number">${pBilling}</div>
  <img src="${BOTTOM_WEDGE_B64}" alt="Footer Banner" class="page-footer-wedge" />
</div>

<!-- PAGE 9: TERMS OF SERVICES (1 & 2.A) -->
<div class="pdf-page">
  <div class="page-top-rule"></div>

  <h2 class="section-title">Terms of Services and Agreement</h2>

  <h3 class="sub-title">1. Services</h3>
  <p class="lettered" style="margin-left: 15pt;"><strong>A.</strong>The Company agrees to give access to builder.thob.studio (hereinafter referred to as “Platform”), as a SaaS solution which also includes the maintenance and the support of the platform as long as the Client is subscribed to the Company; provided the scope of work mentioned above covers the platform access. Else, the Company agrees to supply the project deliverables as mentioned in the scope of the work.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>B.</strong>The Client subscription is defined by the regular payments made to the company as per the agreement.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>C.</strong>The Company may, in its sole discretion, make some or any changes to the Platform which the Company deems necessary or useful to do, this includes;</p>
  <p class="lettered" style="margin-left: 30pt; margin-bottom: 2pt;"><strong>I.</strong>Enhancements - The Company will enhance the quality and/or delivery of the platforms to all its users.</p>
  <p class="lettered" style="margin-left: 30pt; margin-bottom: 2pt;"><strong>II.</strong>Upgrade or update the efficiency and the performance of the Platform.</p>
  <p class="lettered" style="margin-left: 30pt;"><strong>III.</strong>Maintenance and Support. - Making necessary changes to keep the Platform running in the most performant state.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>D.</strong>The Company will provide access to the Client using username/email and password, if and when required. The Company reserves the right to refuse the registration or the login with the Client details, and/or cancel the login, and/or delete the accesses in case of any misuse, discrepancies, or as the Company considers appropriate.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>E.</strong>The Client will notify the Company if they find any bugs, issues, or misuse happening with the Platform. This is also applicable if the Client becomes aware of any violations of the terms of this agreement.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>F.</strong>The Client Agrees</p>
  <p class="lettered" style="margin-left: 30pt; margin-bottom: 2pt;"><strong>I.</strong>that the Platform delivered by the Company shall be used only on one domain and no more, unless stated otherwise in the agreement.</p>
  <p class="lettered" style="margin-left: 30pt; margin-bottom: 2pt;"><strong>II.</strong>any or all the users using the Platform will and shall abode all the Terms and Conditions mentioned in this agreement.</p>
  <p class="lettered" style="margin-left: 30pt; margin-bottom: 2pt;"><strong>III.</strong>to abide by all the Terms and Conditions and the Policies stated by any Third Party Vendor, as and how associated with the platform, in all the cases. The Client will ensure all the compliance deliverables.</p>
  <p class="lettered" style="margin-left: 30pt;"><strong>IV.</strong>to secure all the accounts, passwords, files, and administrative rights provided by the Company.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>G.</strong>The Company shall not be responsible for any loss of data due to incautious behavior or misguided activities performed by the Client.</p>

  <h3 class="sub-title">2. Confidentiality</h3>
  <p class="lettered" style="margin-left: 15pt;"><strong>A.</strong>All the information communicated, acquired, and gathered while performing all the mentioned services shall be held in full trust and confidence by both parties.</p>

  <div class="page-number">${pTerms1}</div>
  <img src="${BOTTOM_WEDGE_B64}" alt="Footer Banner" class="page-footer-wedge" />
</div>

<!-- PAGE 10: CONFIDENTIALITY (CONT) & PROPERTY -->
<div class="pdf-page">
  <div class="page-top-rule"></div>

  <p class="lettered" style="margin-left: 15pt;"><strong>B.</strong>The Client shall not use any of the confidential information acquired, either directly or indirectly, during the service lifetime for personal or commercial benefit.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>C.</strong>The Client shall not disclose or communicate the confidential information to any third party without prior consent from the Company.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>D.</strong>The Client will only disclose the required information to its peers, affiliates, and employees as and when required, and ensure that everyone follows all the points under this agreement.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>E.</strong>The Client and Company, both agree to protect the confidentiality of all the information shared between both parties.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>F.</strong>The Client and the Company agree to undertake reasonable actions in case of unauthorized use of confidential information and prevent the information from becoming public knowledge.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>G.</strong>Both parties shall notify each other in writing in case of any misuse or misappropriation of confidential information.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>H.</strong>None of the confidential information shall be copied by either of the parties unless stated otherwise.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>I.</strong>Any items, files, or code containing confidential information that is in the possession of either of the parties shall remain with the party, and the property will always belong to the original party unless stated otherwise.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>J.</strong>Under this agreement, the obligations of each party shall not apply that is;</p>
  <p class="lettered" style="margin-left: 30pt; margin-bottom: 2pt;"><strong>I.</strong>already public knowledge or either of the parties knows the information. However, if the receiving party already knows the confidential knowledge, it should be disclosed along with the proof.</p>
  <p class="lettered" style="margin-left: 30pt; margin-bottom: 2pt;"><strong>II.</strong>disclosed with proper written consent from either of the parties.</p>
  <p class="lettered" style="margin-left: 30pt;"><strong>III.</strong>been developed independently by either of the parties.</p>

  <h3 class="sub-title">3. Property Rights</h3>
  <p class="lettered" style="margin-left: 15pt;"><strong>A.</strong>The Company reserves all the rights of the Platform to all titled interests.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>B.</strong>The Company shall own and retain all the rights in case the Client develops any kind of applications, inventions, and other technologies that are directly related to the Platform and the services provided under this agreement.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>C.</strong>One one-time cost mentioned in the Commercial and Timeline section of this agreement is utilized for allocating, assigning, developing, and/or deploying all the 3D assets that are required for the project under this agreement. All these 3D assets are of the Company’s Studio Library unless stated otherwise.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>D.</strong>The 3D assets that are exclusively created as per the SOW of this project and have been documented between both parties that the asset's sole ownership remains with the Client, such assets shall not be added to the Studio Product Library.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>E.</strong>The Client is only entitled to the 3D assets from the Studio Library which are covered in the One Time Cost section.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>F.</strong>The client does not have any claim on the Platform that has been deployed as per the SOW of this project.</p>

  <div class="page-number">${pTerms2}</div>
  <img src="${BOTTOM_WEDGE_B64}" alt="Footer Banner" class="page-footer-wedge" />
</div>

<!-- PAGE 11: PROPERTY (CONT) & PAYMENT TERMS -->
<div class="pdf-page">
  <div class="page-top-rule"></div>

  <p class="lettered" style="margin-left: 15pt;"><strong>G.</strong>The Platform services are considered under the Monthly Subscription Plan mentioned in the Commercial and Timeline section of this document.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>H.</strong>All the intellectual property and proprietary rights of the Platform remain with the Company. This also includes all the foregoing development and future upgrades that shall be released for the Platform.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>I.</strong>The complete ownership of the Platform stays with the Company.</p>

  <h3 class="sub-title">4. Payment Terms and Termination</h3>
  <p class="lettered" style="margin-left: 15pt;"><strong>A.</strong>The Client is responsible for making all the payments to the company as described under this agreement and the invoice raised by the Company.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>B.</strong>The Client is responsible for making additional payments to the Company, at the rates based on the type of additional or out-of-scope work raised by the Client.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>C.</strong>The Company reserves a %15 margin for the time and costs that exceed estimates. The Company shall inform the Client in such scenarios.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>D.</strong>Time Cost mentioned in the Commercial and Timeline section of this agreement is utilized for allocating, assigning, developing, and/or deploying all the 3D assets that are required for the project under this agreement.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>E.</strong>The Monthly Subscription Plan Cost is mentioned in the Commercial and Timeline section of this document and is utilized to host, support, and maintain the Platform along with all services that come along as per the plan and fall under this agreement.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>F.</strong>The Company will raise invoices to the Client against all the payments that must be received by the Company in the next 5 working days from the date of invoice.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>G.</strong>Any unpaid amounts are subjected to monthly interest on the outstanding balance. The interest shall be mutually decided by both parties. However, it cannot be less than 2% of the outstanding balance.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>H.</strong>The Company receives the right to terminate the services or development of the project in case payments are not made as per the Billing Schedule mentioned in this document.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>I.</strong>The client will pay the amount disclosed in the Commercial and Timeline section of this document. If any payment is not made as per the agreed Billing Schedule, the company will cease the work happening on the project and will resume once the payment has been done with a buffer period of 5 days.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>J.</strong>All the payments are non-refundable and invoiced to the client unless stated otherwise.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>K.</strong>The Company reserves the right to terminate the agreement for any reason with a notice period of 15 days.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>L.</strong>The Platform shall be discontinued or terminated if the Client decides to stop the monthly subscription payment, and/or if the payments are not made in due time.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>M.</strong>The Monthly Subscription Plan can be canceled anytime by the Client with a notice period of a minimum of 15 days.</p>

  <div class="page-number">${pTerms3}</div>
  <img src="${BOTTOM_WEDGE_B64}" alt="Footer Banner" class="page-footer-wedge" />
</div>

<!-- PAGE 12: MISCELLANEOUS & APPROVALS -->
<div class="pdf-page">
  <div class="page-top-rule"></div>

  <h3 class="sub-title" style="font-weight: bold;">5. Miscellaneous</h3>
  <p class="lettered" style="margin-left: 15pt;"><strong>A.</strong>The Client agrees to indemnify and hold harmless the Company in case of breach of agreement or negligence towards this agreement. This clause remains in force and effect even after the termination of this agreement.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>B.</strong>In no event, does the Company hold any liability for the services delivered to the Client, especially in case of breach of agreement.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>C.</strong>In no event, does the Company hold any liability towards lost profits or revenues, or any direct or indirect consequences however caused due to the use of the Platform.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>D.</strong>In the event of any dispute arising between the Client and the Company, it shall be resolved by arbitration.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>E.</strong>The Client will not assign or transfer rights of this agreement to any third party without any prior documented notice to the Company, and with written approval from the Company.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>F.</strong>All communications between both parties should be documented as much as possible, and appropriate approvals should be taken in any case.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>G.</strong>The Company is not responsible or liable for any failure in the performance of the Platform caused due to uncontrollable situations or unpredictable conditions.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>H.</strong>No modifications shall be made to this agreement unless any clauses of this agreement are discussed and approved by both parties in writing.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>I.</strong>This agreement is legal and binding between both the parties, The Client and The Company as stated in the Definitions section of this document. This agreement may be entered into and is legal and binding in the city of Pune, Maharashtra, India.</p>
  <p class="lettered" style="margin-left: 15pt;"><strong>J.</strong>The Client and The Company, both agree that this document is signed by the representative to have the authority to agree with the company represented by both.</p>

  <p style="margin-top: 14pt;">
    Upon approval of this agreement, The Company expects that the project will be completed as per the timelines mentioned in the Commercial and Timeline section of this document. This depends greatly on the efficiency of receiving all the needed content and how fast the strategy is approved.
  </p>
  <p>
    Upon receiving and signing this proposal, you are agreeing that any communal information is confidential and will not be shared with any third parties without The Company's permission.
  </p>

  <div class="page-number">${pTerms4}</div>
  <img src="${BOTTOM_WEDGE_B64}" alt="Footer Banner" class="page-footer-wedge" />
</div>

<!-- PAGE 13: FORMAL SIGN-OFF & OFFICIAL SEAL -->
<div class="pdf-page" id="pdf-section-signatures" data-section="signatures" title="Signatures (Click to edit)">
  <div class="page-top-rule"></div>

  <div class="keep-together" style="margin-top: 0;">
    <h2 class="section-title">Approvals:</h2>
    <p class="no-indent" style="font-weight: bold; margin-bottom: 25pt;">Date: ${escapeHtml(formatDisplayDate(data.date))}</p>

    <div class="signature-grid">
      <div class="signature-box">
        <div class="signature-line"><span class="signature-title" style="padding-bottom: 3pt;">${escapeHtml(data.executive_name || '')}</span></div>
        <div class="signature-title">Executive Name</div>
      </div>

      <div class="signature-box">
        <div class="signature-line"><span class="signature-title" style="padding-bottom: 3pt;">${escapeHtml(data.client_name || data.proposal_for || '')}</span></div>
        <div class="signature-title">Client Signature</div>
      </div>
    </div>
  </div>

  <div class="keep-together" style="margin-top: 30pt;">
    <div class="signature-grid">
      <div class="signature-box">
        <div class="signature-line" style="min-height: 80pt; position: relative;">
          ${executiveSig ? `<img src="${executiveSig}" alt="Executive Signature" class="signature-img" style="max-height: 70pt;" />` : ''}
          ${companySeal ? `<img src="${companySeal}" alt="Official Seal" class="stamp-img" style="max-height: 95pt; max-width: 95pt; right: -10pt; bottom: -5pt;" />` : ''}
        </div>
        <div class="signature-title">thob 3D Studios Private Limited</div>
      </div>

      <div class="signature-box">
        <div class="signature-line" style="min-height: 80pt;"></div>
        <div class="signature-title">Client Signature:</div>
      </div>
    </div>
  </div>

  <div class="page-number">${pSignatures}</div>
  <img src="${BOTTOM_WEDGE_B64}" alt="Footer Banner" class="page-footer-wedge" />
</div>

${includeInteractions ? PROPOSAL_PREVIEW_SCRIPT : ''}

</body>
</html>`;
}

function escapeHtml(str: string): string {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
