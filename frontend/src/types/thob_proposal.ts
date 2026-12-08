export interface DeliverableItem {
  category: string;
  description?: string;
  items?: string[];
}

export interface ScopeOfWork {
  objective: string;
  primary_deliverables: DeliverableItem[];
  fabric_scanning: string;
  builder_platform_access: string;
  platform_support: string[];
  content_disclaimer: string;
}

export interface TimelineEstimate {
  category: string;
  items: string;
  duration?: string;
  hours?: string;
}

export interface MonthlyPricingItem {
  item: string;
  unit_cost: number;
  months: number;
  total: number;
}

export interface MonthlyPricing {
  items: MonthlyPricingItem[];
  subtotal: number;
  annual_discount_pct: number;
  annual_discount_amount: number;
  total_payable: number;
}

export interface OneTimePricingItem {
  item: string;
  unit_cost: number;
  units: number;
  total: number;
}

export interface OneTimePricing {
  items: OneTimePricingItem[];
  subtotal: number;
  discount_pct: number;
  discount_amount: number;
  total_payable: number;
}

export interface CommercialAndTimeline {
  intro_note?: string;
  timelines: TimelineEstimate[];
  timeline_note?: string;
  project_duration?: string;
  monthly_pricing: MonthlyPricing;
  one_time_pricing: OneTimePricing;
  currency_symbol: string;
  key_points: string[];
  commercial_terms: string[];
}

export interface ThirdPartyPayment {
  intro: string;
  options: string[];
  note: string;
}

export interface BillingScheduleSection {
  title: string;
  description?: string;
  items?: string[];
  note?: string;
}

export interface BillingSchedule {
  sections?: BillingScheduleSection[];
  project_initializing?: string[];
  payment_frequency?: string[];
  advance_payment_terms?: string;
  billing_payment_terms?: string[];
  third_party_terms?: ThirdPartyPayment;
  payment_information?: string;
}

export interface ThobProposalData {
  proposal_for: string;
  date: string;
  proposal_number: string;
  client_contact_person: string;
  client_city?: string;
  
  scope_of_work: ScopeOfWork;
  commercial_and_timeline: CommercialAndTimeline;
  billing_schedule: BillingSchedule;
  
  executive_name: string;
  client_name: string;
  signature_url?: string;
  stamp_url?: string;
  /** "Version 2 · Oct 9, 2026" — stamped on the cover at send time, never saved in the draft */
  version_label?: string;
}

export const DEFAULT_THOB_PROPOSAL_DATA: ThobProposalData = {
  proposal_for: "Company Name",
  date: "Oct 8, 2026",
  proposal_number: "",
  client_contact_person: "Mr. Contact Person, Company Name",
  client_city: "City",
  scope_of_work: {
    objective: "To create an interactive 3D Customisation tool for Shirt, Trousers, and Suit; to make it live on the website across two domains, along with the project development and integration support for a limited time.",
    primary_deliverables: [
      {
        category: "thob Builder Platform",
        description: "Access to the [builder.thob.studio](https://builder.thob.studio/)",
      },
      {
        category: "Projects",
        items: [
          "Shirt and Trouser projects as per the [standard project template](https://preview.thob.studio/?projectId=5cba61f7-0fbe-4ec6-8bd1-ff10654b8dbe).",
          "Suit project as per [Standard Suit template](https://preview.thob.studio/?projectId=5cba61f7-0fbe-4ec6-8bd1-ff10654b8dbe).",
        ],
      },
      {
        category: "Design and Project Support",
        description: "The Suit project shall be modified to adjust the deliverables as per the reference of Suit Supply.",
      },
      {
        category: "Integration Support",
        description: "Laravel and WordPress integration Support",
      },
    ],
    fabric_scanning: "The Client will provide us with 150 fabrics, which shall be scanned, processed, and shall be available to be used in the thob Builder Platform.",
    builder_platform_access: "You will be subscribed to the Walk Plan with access to publish and integrate up to 3 projects.",
    platform_support: [
      "Adding meta property to every attribute and option based on the content provided by the Client.",
      "Adding a simple json editor for editing meta property.",
      "Adding parameters and attributes excluding fabrics.",
      "Adding parameters for fabric based on the content provided by the Client.",
      "WooCommerce or WordPress Integration Support.",
      "Providing thob SDK and integration support for Laravel integration.",
    ],
    content_disclaimer: "Any Visual and Written Content which directly relates to the branding and styling guidelines of the business or the website are to be provided by the Client, unless and until specified clearly for the course of content creation.",
  },
  commercial_and_timeline: {
    intro_note: "The following timelines and cost specifics are for the resources that would be dedicated to Company Name, during the project lifecycle. An account manager will be the Point of Contact for all the members of the team and the client for any sort of query being technical or consulting. The total amount would be payable to thob 3D Studios Private Limited.",
    timelines: [
      { category: "Builder Platform", items: "Walk Plan", duration: "Access Available On Contract Sign-off", hours: "Access Available On Contract Sign-off" },
      { category: "Platform Support", items: "Ad-Hoc", duration: "40 hours monthly", hours: "40 hours monthly" },
    ],
    timeline_note: "",
    project_duration: "30 to 45 days",
    monthly_pricing: {
      items: [
        { item: "Walk Plan", unit_cost: 39999, months: 12, total: 479988 },
        { item: "Platform Support", unit_cost: 12499, months: 3, total: 37497 },
      ],
      subtotal: 517485,
      annual_discount_pct: 20,
      annual_discount_amount: 103497,
      total_payable: 413988,
    },
    one_time_pricing: {
      items: [
        { item: "Fabric Scanning", unit_cost: 299, units: 150, total: 44850 },
      ],
      subtotal: 44850,
      discount_pct: 25,
      discount_amount: 11212,
      total_payable: 33638,
    },
    currency_symbol: "₹",
    key_points: [
      "The project setup along with all the scope of work mentioned in the Platform Support, is expected to set up and run for a period of 30 to 45 days.",
      "We would also be utilizing the 3D Configurator developed for your brand as part of our marketing collateral, showcasing our association with your esteemed brand while promoting the solution.",
    ],
    commercial_terms: [
      "The project setup and deliverables timelines are highly dependent on the details received from the client.",
      "The standard template only comes with 3D Models shown in the template and does not include any fabric or other meta properties mentioned in the template.",
      "The given cost does not include any domain costs.",
      "Hosting and integration of the page shall be provided and covered under the platform access.",
      "Any other content creation, apart from the scope, shall be charged at extra.",
      "Any additional 3D models development would be a one-time-cost payment and if and when required, or upon request from the Client, the 3D model files under the scope of this work, shall be submitted to the Client.",
      "The Platform Support is an Ad-Hoc service, and is only applicable unless and until, it is attached to any paid plans.",
      "The Client will provide and send all the fabric swatches as per required specifications to the Company office for scanning and processing.",
      "The given cost does not cover any scope of work for the website or any aspects of the ecommerce development. If required, the Client can send requirements in writing and shall be covered at an additional charge.",
      "The Annual Discount is either applicable if the complete amount mentioned above is paid in one installment, at the start of the project, if the Client chooses to pay using wire or bank transfer.",
      "Or, The Annual Discount is applicable if the amount is payable through the subscription payment link provided by the client.",
      "The Client has the option to forfeit the annual discount and sign up for either monthly, quarterly or half yearly commitments.",
      "Shared pricing deck and mentioned budget estimates are valid only for 30 days of them being shared with the client.",
      "An 18% GST shall be applicable on the given cost if billed in INR.",
      "A payment link for subscription shall be shared with the Client to approve and pay for an annual mandate.",
      "International Debit and Credits are currently not acceptable.",
      "If you would like to pay from an International bank account, we can provide our International Bank Account details based on your region, however, the International Charges are different and are based on the regions.",
      "Third-party charges will be applied extra, if any. Shall be informed to the Client accordingly.",
    ],
  },
  billing_schedule: {
    sections: [
      {
        title: "Project Initializing:",
        items: [
          "50% of the estimated One Time Pricing; and",
          "Subscription Link for Walk Plan shall initiate the project.",
        ],
      },
      {
        title: "Payment Frequency:",
        items: [
          "Single installment of complete cost for 12 months, if done by wire or bank transfer; or",
          "A monthly payment using Subscription Payment Link",
        ],
      },
      {
        title: "Advance Payment Scheduling:",
        description: "If there is any payment agreement between the Client and the Company, where advance payment is expected from the Client, an invoice shall be raised as per the decided date, and payments are to be made within 5 working days of the invoice date.",
        items: [],
      },
      {
        title: "Billing Payment",
        items: [
          "The invoice shall be raised on contract signing and based on payment frequency.",
          "Payments are to be made within 3 working days of the invoice date.",
        ],
      },
      {
        title: "Third-Party Payment:",
        description: "If there are any third-party vendors involved in the accounting of the project, the payments will be made in either two ways (the choice of payments stays with the Client);",
        items: [
          "Invoice from the third party shall be raised directly to the client and the Client will directly make the payment to the vendor as per the invoice.",
          "The company will be making payments on behalf of the client, and the reimbursement amount shall be added to the billing schedule of the client.",
        ],
        note: "For this, the company has to be incorporated in India along with DPIIT Certificate and/or registered with MSME.",
      },
      {
        title: "Payment information:",
        description: "The Bank account or the payment method, through or on which the payments are to be made, shall be mentioned in the invoice.",
        items: [],
      },
    ],
    project_initializing: [
      "50% of the estimated One Time Pricing; and",
      "Subscription Link for Walk Plan shall initiate the project.",
    ],
    payment_frequency: [
      "Single installment of complete cost for 12 months, if done by wire or bank transfer; or",
      "A monthly payment using Subscription Payment Link",
    ],
    advance_payment_terms: "If there is any payment agreement between the Client and the Company, where advance payment is expected from the Client, an invoice shall be raised as per the decided date, and payments are to be made within 5 working days of the invoice date.",
    billing_payment_terms: [
      "The invoice shall be raised on contract signing and based on payment frequency.",
      "Payments are to be made within 3 working days of the invoice date.",
    ],
    third_party_terms: {
      intro: "If there are any third-party vendors involved in the accounting of the project, the payments will be made in either two ways (the choice of payments stays with the Client);",
      options: [
        "Invoice from the third party shall be raised directly to the client and the Client will directly make the payment to the vendor as per the invoice.",
        "The company will be making payments on behalf of the client, and the reimbursement amount shall be added to the billing schedule of the client.",
      ],
      note: "For this, the company has to be incorporated in India along with DPIIT Certificate and/or registered with MSME.",
    },
    payment_information: "The Bank account or the payment method, through or on which the payments are to be made, shall be mentioned in the invoice.",
  },
  executive_name: "Executive Name",
  client_name: "Client Name",
  signature_url: "",
  stamp_url: "",
};
