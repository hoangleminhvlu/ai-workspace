/**
 * TARA AI Workspace - Cấu hình runtime độc lập cho máy trạm
 * Kết nối AI Gateway
 */
window.TARA_CONFIG = {
  // ---------------------------------------------------------------------
  // AI GATEWAY — Policy Enforcement Point
  // ---------------------------------------------------------------------
  API_GATEWAY_URL: "https://aigate.is-tech.vn",
  WS_GATEWAY_URL: "wss://aigate.is-tech.vn",
  // ---------------------------------------------------------------------
  // AI PLATFORM — API nghiệp vụ (chat/rag) phía sau AI Gateway
  // ---------------------------------------------------------------------
  DEFAULT_MODEL: "gemma4:pro",
  ORG_ID: "AI-TECH",
  LOCATION: "FITLAB-03",

  MODEL_LIST: {
  },

  DOMAINS: {
  },

  STORAGE: {
    "Public":"Công khai:public_knowledge",
    "Admin":"Hành chính:admin_knowledge",
    "Projects":"Dự án:project_knowledge",
    "Finance":"Tài chính:finance_knowledge",
    "Human":"Nhân sự:human_knowledge",
    "Tech":"Kỹ thuật:tech_knowledge",
    "Personal":"Cá nhân:personal_knowledge"
  }
};
