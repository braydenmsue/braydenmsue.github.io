// ---------------------------------------------------------------------------
// Site configuration — edit these to personalise your portfolio
// ---------------------------------------------------------------------------
export const NAME = "Brayden Sue";
export const TITLE = "Lorem Ipsum";
// The big line in the homepage hero. Wrap a word in *asterisks* to set it in the serif italic.
export const HEADLINE = "Lorem ipsum dolor sit amet, *consectetur* adipiscing elit.";
// One or two sentences shown in the hero at the top of the homepage.
export const BIO =
  "Lorem ipsum dolor sit amet, consectetur adipiscing elit. " +
  "Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.";

// The About section — one string per paragraph.
export const ABOUT: string[] = [
  "Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor " +
    "incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud " +
    "exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.",
  "Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu " +
    "fugiat nulla pariatur. Excepteur sint occaecat cupidatat non proident.",
];

// Shown as icons in the nav and as links in the footer. Leave undefined to hide.
export const SOCIAL_LINKS: { github?: string; linkedin?: string; instagram?: string; email?: string } = {
  github: "https://github.com/braydenmsue",
  linkedin: "https://www.linkedin.com/in/braydensue",
  instagram: "https://www.instagram.com/braydenmsue",
  email: "braydenmsue@gmail.com",
};

// Free access key from https://web3forms.com (it's safe to publish — it only
// allows sending messages to your inbox). Until it's set, the contact page
// shows a placeholder instead of the form.
export const WEB3FORMS_ACCESS_KEY: string | undefined = undefined;

// Projects live in content/projects/*.md — see sample-project.md for the format.
// Blog posts live in content/posts/*.md.

export const EXPERIENCE: { role: string; company: string; dates: string; points?: string[] }[] = [
  {
    role: "Lorem Ipsum",
    company: "Dolor Sit Amet",
    dates: "Jan 2025 – Present",
    points: [
      "Lorem ipsum dolor sit amet, consectetur adipiscing elit.",
      "Sed do eiusmod tempor incididunt ut labore et dolore.",
    ],
  },
];

export const EDUCATION: { degree: string; school: string; dates: string }[] = [
  {
    degree: "Lorem Ipsum Dolor",
    school: "Consectetur University",
    dates: "Sep 2020 – Apr 2024",
  },
];

export const SKILLS: string[] = ["Lorem", "Ipsum", "Dolor", "Sit", "Amet"];

// Drop your resume at public/resume.pdf and Resume buttons appear in the nav
// and the Experience section.
export const RESUME_FILE = "resume.pdf";
