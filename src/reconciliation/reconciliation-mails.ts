interface MailContent {
  subject: string;
  text: string;
}

export function newIssuesMail(reportDate: string, count: number): MailContent {
  return {
    subject: `ការផ្ទៀងផ្ទាត់ PayWay៖ មានបញ្ហា ${count} / PayWay reconciliation: ${count} to check`,
    text: `របាយការណ៍ថ្ងៃ ${reportDate} មានទិន្នន័យ ${count} ដែលមិនត្រូវគ្នាជាមួយ PayWay។ សូមពិនិត្យមើល។

The report up to ${reportDate} found ${count} new or changed differences with PayWay.
See GET /api/v1/reconciliation/issues.
`,
  };
}

export function failedRunMail(reportDate: string): MailContent {
  return {
    subject: 'ការផ្ទៀងផ្ទាត់ PayWay បរាជ័យ / PayWay reconciliation keeps failing',
    text: `ការផ្ទៀងផ្ទាត់សម្រាប់ថ្ងៃ ${reportDate} បានបរាជ័យច្រើនដង។

The report up to ${reportDate} failed several times. It is tried again every hour.
See GET /api/v1/reconciliation/runs for the reason.
`,
  };
}
