// Vamsha Runtime Configuration Guide
//
// Open this file in Notepad or any text editor to change settings.
//
// 1. Leave apiUrl blank ("") to use the default relative path (../vamsha_db/api.php).
// 2. Set apiUrl to a full URL (e.g. "https://vaiswanara.com/vamsha_db/api.php") to use a remote server.
// 3. For read-only static hosting (like GitHub Pages without a PHP server), set apiUrl to "./data.json".
window.VAMSHA_CONFIG = {
  apiUrl: "", // Set to "" for default relative path, or full URL for remote server, or "./data.json" for static hosting

  // Administrator Contact Details (Shown on password lock screen)
  adminContactEmail: "vaiswanara@gmail.com", // Add admin email here (e.g. "example@mail.com")
  adminContactPhone: "+91 9482094290", // Add admin phone here (e.g. "+91 98765 43210")

  // Passwords are NEVER stored here. They are verified only on the server
  // using Cloudflare secrets (ADMIN_PASSWORD / FAMILY_PASSWORD).
  // Static hosting without a server cannot verify passwords.

  // Set to true if you want to require the family password on PHP server deployment too.
  requireFamilyLockOnPhp: false,

  // Profile ID prefix (e.g., "PID" or "HID" or "KID") for new profiles.
  pidPrefix: "PID",

  // For Multi-Family Branching:
  // Branch passwords and root members are now managed securely from the Admin Panel.
  // (Branches configured in the Admin Panel settings are verified on the server side).
  familyBranches: {}
};



