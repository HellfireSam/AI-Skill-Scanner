/**
 * The source-tree inventory. Each entry is one shipped page, captured from the
 * seeded application into a static review page. Variants (config tabs) are
 * captured automatically.
 */
export const PAGES = [
  { id: "admin-dashboard", group: "Admin · Overview", label: "Dashboard", path: "/admin/dashboard", auth: "admin" },
  { id: "admin-question-log", group: "Admin · Content", label: "Question log", path: "/admin/questions", auth: "admin" },
  { id: "admin-new-question", group: "Admin · Content", label: "New question", path: "/admin/questions/new", auth: "admin" },
  { id: "admin-config-mcq", group: "Admin · Question config", label: "Question config · Multiple choice", path: "/admin/questions/it-json-incident-extraction/config", auth: "admin" },
  { id: "admin-config-single", group: "Admin · Question config", label: "Question config · Single prompt", path: "/admin/questions/finance-vendor-invoice-audit/config", auth: "admin" },
  { id: "admin-config-conversation", group: "Admin · Question config", label: "Question config · Conversation", path: "/admin/questions/operations-fix-prioritisation-evidence/config", auth: "admin" },
  { id: "admin-demo-mcq", group: "Admin · Session demos", label: "Examinee preview · Multiple choice", path: "/admin/questions/it-json-incident-extraction/examinee", auth: "admin" },
  { id: "admin-demo-single", group: "Admin · Session demos", label: "Examinee preview · Single prompt", path: "/admin/questions/finance-vendor-invoice-audit/examinee", auth: "admin" },
  { id: "admin-demo-conversation", group: "Admin · Session demos", label: "Examinee preview · Conversation", path: "/admin/questions/operations-fix-prioritisation-evidence/examinee", auth: "admin", waitFor: ".composer-input" },
  { id: "admin-question-sessions-mcq", group: "Admin · Reports", label: "Question sessions · Multiple choice", path: "/admin/questions/it-json-incident-extraction/sessions", auth: "admin" },
  { id: "admin-question-sessions-single", group: "Admin · Reports", label: "Question sessions · Single prompt", path: "/admin/questions/finance-vendor-invoice-audit/sessions", auth: "admin" },
  { id: "admin-question-sessions-conversation", group: "Admin · Reports", label: "Question sessions · Conversation", path: "/admin/questions/operations-fix-prioritisation-evidence/sessions", auth: "admin" },
  { id: "admin-session-report-mcq", group: "Admin · Reports", label: "Session report · Multiple choice", path: "/sessions/8587", auth: "admin" },
  { id: "admin-session-report-single", group: "Admin · Reports", label: "Session report · Single prompt", path: "/sessions/8541", auth: "admin" },
  { id: "admin-session-report-conversation", group: "Admin · Reports", label: "Session report · Conversation", path: "/sessions/8607", auth: "admin" },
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
  { id: "employee-assessment-result", group: "Employee · Results", label: "Assessment report", path: "/employee/assessments/1049/result", auth: "employee-it" },
  { id: "employee-session-mcq", group: "Employee · Sessions", label: "Session · Multiple choice", path: "/employee/questions/it-json-incident-extraction", auth: "employee-it", waitFor: "text=Your selection" },
  { id: "employee-session-single", group: "Employee · Sessions", label: "Session · Single prompt", path: "/employee/questions/finance-vendor-invoice-audit", auth: "employee", waitFor: "text=Your prompt" },
  { id: "employee-session-conversation", group: "Employee · Sessions", label: "Session · Conversation", path: "/employee/questions/operations-fix-prioritisation-evidence", auth: "employee", waitFor: ".composer-input" },
];
