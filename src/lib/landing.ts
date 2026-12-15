// Content shared by the homepage and the hub draft: credits, community links.
// From the Discord member list (2026-11-19), grouped by each person's main role. Bots left out.
// Silkscreen's pixel "&" reads like a "$", so titles draw it in Onest. Group titles wear their Discord role colors: holographic, or a two-color gradient. No colors = plain gray.
export const holo = ["#a9c9ff", "#ffbbec", "#ffc3a0"];
export const credits = [
  { group: "Founders", colors: holo, names: ["Yuse", "shokkoh"] },
  { group: "Dev. & Community Admin", colors: holo, names: ["MrBrunoh"] },
  { group: "Moderators", colors: ["#c81261", "#ff6a3d"], names: ["Inmortalpx", "Immortal_Hemp", "Jackit0", "John Misinformation", "Kyo", "Lucasispedroche", "Rhey", "Sinorox"] },
  // ponytail: one list until Bruno sends who is a modeler, designer or animator; then split it into three groups.
  { group: "Creative Team", colors: ["#6b89ff", "#9ff1ff"], names: ["bétrayal", "Chimas", "GGez", "Helark", "Jannsi", "Jota", "Markdark901", "Quack", "SamB", "Vedex", "wateerr", "Yolt", "Yoshito"] },
  { group: "Helpers", colors: ["#c66816", "#fff07a"], names: ["Antro", "Lekushy", "Lirou", "narukebaransu", "Suzu"] },
  { group: "Beta Testers", colors: [], names: ["Zone"] },
];
export const patreon = "https://www.patreon.com/DragonMineZ";
export const links = [
  { name: "Discord", icon: "fa-brands fa-discord", href: "https://discord.com/servers/dragonmine-z-1216429657273012415", text: "Talk with the team, report bugs, share ideas." },
  { name: "Patreon", icon: "fa-brands fa-patreon", href: patreon, text: "Support development and get early access." },
  { name: "GitHub", icon: "fa-brands fa-github", href: "https://github.com/DragonMineZ/dragonminez", text: "Help with code and issues." },
  { name: "Crowdin", icon: "fa-solid fa-language", href: "https://translate.dragonminez.com", text: "Translate DragonMineZ into your language." },
];

