// "Our Story" (/story): the three of us, standing together in 3D beside the letter. Each skin lives in
// public/story/skins/<skin>.png (64x64, or the old 64x32 layout); slim = the 3-pixel "Alex" arms. Shown in this order,
// left to right.
// Roles are drafts until the story text is in.

export interface StoryPerson {
  id: string;
  name: string;
  role: string;
  skin: string;
  slim: boolean;
}

/** One letter from the three of us, per language (src/i18n/story/<lang>.ts). */
export interface StoryLetter {
  heading: string;
  paragraphs: string[];
  signoff: string;
}

export const people: StoryPerson[] = [
  { id: "yuse", name: "ImYuseix", role: "Founder", skin: "imyuseix", slim: false },
  { id: "shokkoh", name: "ezShokkoh", role: "Founder", skin: "ezshokkoh", slim: true },
  { id: "mrbrunoh", name: "MrBrunoh", role: "Dev & Community Admin", skin: "mrbrunoh", slim: true },
];
