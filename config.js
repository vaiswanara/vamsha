// Vamsha Runtime Configuration Guide
//
// Open this file in Notepad or any text editor to change settings.
//
// 1. Leave apiUrl blank ("") to use the default relative path (../vamsha_db/api.php).
// 2. Set apiUrl to a full URL (e.g. "https://vaiswanara.com/vamsha_db/api.php") to use a remote server.
// 3. For read-only static hosting (like GitHub Pages without a PHP server), set apiUrl to "./data.json".
window.VAMSHA_CONFIG = {
  apiUrl: "./data.json",

  // Administrator Contact Details (Shown on password lock screen)
  adminContactEmail: "vaiswanara@gmail.com", // Add admin email here (e.g. "example@mail.com")
  adminContactPhone: "9494949494"  // Add admin phone here (e.g. "+91 98765 43210")
};
