// Supabase 專案設定
// 到 Supabase 專案 → Project Settings → API（或 Data API）複製下面兩個值。
// anon（public）金鑰本來就會出現在網頁裡，安全靠資料庫的權限規則（supabase/schema.sql）。
// 絕對不要把 service_role 金鑰放在這裡。
window.CREW_CONFIG = {
  supabaseUrl: '',
  supabaseAnonKey: ''
};
