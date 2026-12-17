/**
 * The source-tree inventory. Each entry is one shipped page, captured from the
 * seeded application into a static review page. Variants (tabs) are captured
 * automatically.
 *
 * Retired routes (`/admin/questions`, `/admin/questions/new`) redirect to the
 * Assessments list and are not captured as pages (#395). Employee sessions are
 * delivered Attempt Questions, so those entries start the review employee's
 * Attempt before capturing; `startAssessment` names the pilot Assessment.
 */
export const PAGES = [
  { id: "admin-dashboard", group: "Admin · Overview", label: "Dashboard", path: "/admin/dashboard", auth: "admin" },
  { id: "admin-config-mcq", group: "Admin · Question config", label: "Question config · Multiple choice", path: "/admin/questions/it-json-incident-extraction/config", auth: "admin" },
  { id: "admin-config-single", group: "Admin · Question config", label: "Question config · Single prompt", path: "/admin/questions/finance-vendor-invoice-audit/config", auth: "admin" },
  { id: "admin-config-conversation", group: "Admin · Question config", label: "Question config · Conversation", path: "/admin/questions/operations-fix-prioritisation-evidence/config", auth: "admin" },
  { id: "admin-demo-mcq", group: "Admin · Session demos", label: "Examinee preview · Multiple choice", path: "/admin/questions/it-json-incident-extraction/examinee", auth: "admin", waitFor: "[data-answer-key-surface]" },
  { id: "admin-demo-single", group: "Admin · Session demos", label: "Examinee preview · Single prompt", path: "/admin/questions/finance-vendor-invoice-audit/examinee", auth: "admin", waitFor: "text=Your prompt" },
  { id: "admin-demo-conversation", group: "Admin · Session demos", label: "Examinee preview · Conversation", path: "/admin/questions/operations-fix-prioritisation-evidence/examinee", auth: "admin", waitFor: ".composer-input" },
  { id: "admin-question-sessions-mcq", group: "Admin · Reports", label: "Question sessions · Multiple choice", path: "/admin/questions/it-json-incident-extraction/sessions", auth: "admin" },
  { id: "admin-question-sessions-single", group: "Admin · Reports", label: "Question sessions · Single prompt", path: "/admin/questions/finance-vendor-invoice-audit/sessions", auth: "admin" },
  { id: "admin-question-sessions-conversation", group: "Admin · Reports", label: "Question sessions · Conversation", path: "/admin/questions/operations-fix-prioritisation-evidence/sessions", auth: "admin" },
  { id: "admin-session-report-mcq", group: "Admin · Reports", label: "Session report · Multiple choice", path: "/admin/questions/it-json-incident-extraction/sessions", auth: "admin", resolve: { link: 'a[href^="/sessions/"]' } },
  { id: "admin-session-report-single", group: "Admin · Reports", label: "Session report · Single prompt", path: "/admin/questions/finance-vendor-invoice-audit/sessions", auth: "admin", resolve: { link: 'a[href^="/sessions/"]' } },
  { id: "admin-session-report-conversation", group: "Admin · Reports", label: "Session report · Conversation", path: "/admin/questions/operations-fix-prioritisation-evidence/sessions", auth: "admin", resolve: { link: 'a[href^="/sessions/"]' } },
  { id: "admin-assessments", group: "Admin · Assessments", label: "Assessments", path: "/admin/assessments", auth: "admin" },
  {
    id: "admin-assessment-builder",
    group: "Admin · Assessments",
    label: "Assessment builder",
    path: "/admin/assessments",
    auth: "admin",
    resolve: { link: 'a[href^="/admin/assessments/"]' },
  },
  { id: "admin-accounts", group: "Admin · People", label: "Manage accounts", path: "/admin/people", auth: "admin" },
  { id: "admin-usage-cost", group: "Admin · Operator console", label: "Usage & cost", path: "/admin/cost", auth: "admin" },
  { id: "admin-configuration-register", group: "Admin · Operator console", label: "Configuration register", path: "/admin/configuration", auth: "admin" },
  { id: "admin-platform-record", group: "Admin · Operator console", label: "Platform record", path: "/admin/platform", auth: "admin" },
  { id: "auth-login", group: "Admin · Access", label: "Sign in", path: "/login", auth: "public" },
  { id: "employee-home", group: "Employee · Home", label: "Employee home", path: "/employee", auth: "employee" },
  { id: "employee-assessments", group: "Employee · Assessments", label: "Assessments list", path: "/employee/assessments", auth: "employee" },
  {
    id: "employee-assessment-result",
    group: "Employee · Results",
    label: "Assessment report",
    path: "/employee/assessments?tab=completed",
    auth: "employee-it",
    resolve: { link: 'a[aria-label^="View report for"]' },
  },
  {
    id: "employee-session-mcq",
    group: "Employee · Sessions",
    label: "Session · Multiple choice",
    path: "/employee/assessments",
    auth: "employee-it",
    startAssessment: "Incident response essentials",
    waitFor: "[data-answer-key-surface]",
  },
  {
    id: "employee-session-ordering",
    group: "Employee · Sessions",
    label: "Session · Ordering",
    path: "/employee/assessments",
    auth: "employee-it",
    startAssessment: "Ordering essentials",
    waitFor: "[data-answer-key-surface]",
  },
  {
    id: "employee-session-single",
    group: "Employee · Sessions",
    label: "Session · Single prompt",
    path: "/employee/assessments",
    auth: "employee",
    startAssessment: "Vendor spend audit",
    waitFor: "text=Your prompt",
  },
  {
    id: "employee-session-conversation",
    group: "Employee · Sessions",
    label: "Session · Conversation",
    path: "/employee/assessments",
    auth: "employee",
    startAssessment: "Meeting notes to action list",
    waitFor: ".composer-input",
  },
];
