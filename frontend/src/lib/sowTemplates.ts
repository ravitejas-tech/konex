import type { ScopeOfWork } from '../types/thob_proposal';

export interface SowTemplate {
  id: string;
  name: string;
  category: string;
  description: string;
  tags: string[];
  scope_of_work: ScopeOfWork;
  default_email_subject: string;
  default_email_body: string;
}

export const SOW_TEMPLATES: SowTemplate[] = [
  {
    id: 'thob_proposal_template',
    name: 'thob proposal template',
    category: 'THOB Standard',
    description: 'Standard 13-page THOB 3D Studio Scope of Work proposal template with complete deliverables, fabric scanning, and platform support.',
    tags: ['3D Configurator', 'Apparel', 'Fabric Scanning', 'THOB Standard'],
    scope_of_work: {
      objective: 'To create an interactive 3D Customisation tool for Shirt, Trousers, and Suit; to make it live on the website across two domains, along with the project development and integration support for a limited time.',
      primary_deliverables: [
        {
          category: 'thob Builder Platform',
          description: 'Access to the builder.thob.studio',
        },
        {
          category: 'Projects',
          items: [
            'Shirt and Trouser projects as per the standard project template.',
            'Suit project as per Standard Suit template.',
          ],
        },
        {
          category: 'Design and Project Support',
          description: 'The Suit project shall be modified to adjust the deliverables as per the reference of Suit Supply.',
        },
        {
          category: 'Integration Support',
          description: 'Laravel and WordPress integration Support',
        },
      ],
      fabric_scanning: 'The Client will provide us with 150 fabrics, which shall be scanned, processed, and shall be available to be used in the thob Builder Platform.',
      builder_platform_access: 'You will be subscribed to the Walk Plan with access to publish and integrate up to 3 projects.',
      platform_support: [
        'Adding meta property to every attribute and option based on the content provided by the Client.',
        'Adding a simple json editor for editing meta property.',
        'Adding parameters and attributes excluding fabrics.',
        'Adding parameters for fabric based on the content provided by the Client.',
        'WooCommerce or WordPress Integration Support.',
        'Providing thob SDK and integration support for Laravel integration.',
      ],
      content_disclaimer: 'Any Visual and Written Content which directly relates to the branding and styling guidelines of the business or the website are to be provided by the Client, unless and until specified clearly for the course of content creation.',
    },
    default_email_subject: 'Proposal for 3D Customisation & Configurator Tool - {{company}}',
    default_email_body: `<p>Dear {{name}},</p>
<p>Thank you for connecting with us regarding your 3D customization and interactive product visualization requirements. We are pleased to submit our formal Scope of Work and Commercial Proposal for the <strong>thob proposal template.</strong>.</p>
<p>This proposal outlines the deployment of the THOB 3D Studio platform, proprietary fabric scanning for 150 fabrics, and seamless website integration for your product lines.</p>
<p>Please review the attached proposal PDF for complete technical deliverables, timeline breakdown, and commercial terms.</p>
<p>Best regards,<br><strong>{{sender_name}}</strong><br>THOB 3D Studios Private Limited</p>`,
  },
];

/** Pre-selected when a new proposal starts: the THOB template, when it exists. */
export const DEFAULT_SOW_TEMPLATE_ID = SOW_TEMPLATES.find((t) => t.id === 'thob_proposal_template')?.id ?? '';

export function getSowTemplateById(id?: string): SowTemplate {
  if (!id) return SOW_TEMPLATES[0];
  const found = SOW_TEMPLATES.find((t) => t.id === id || (id === 'apparel_3d_configurator' && t.id === 'thob_proposal_template'));
  return found || SOW_TEMPLATES[0];
}
