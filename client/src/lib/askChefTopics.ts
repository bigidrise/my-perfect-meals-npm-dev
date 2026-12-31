/**
 * Fixed help topics a page can hand to Ask Chef. Only these keys are accepted
 * from the URL, so a link can never put its own text into the conversation.
 * `about` is the page's existing guidance; `question` is an editable draft that
 * is never sent until the member presses Send.
 */
export const ASK_CHEF_TOPICS = {
  pets: {
    title: "My Perfect Pets",
    about: "Companion Nutrition Intelligence uses the same adaptive protocol engine that powers your human meal plans — rebuilt for canine wellness. Create a dog profile, set wellness goals, and generate personalized recipes that pass through our Toxic Ingredient Firewall before you see them.",
    question: "How do I use My Perfect Pets?",
  },
  "dog-scanner": {
    title: "Dog Ingredient Safety Scanner",
    about: "Type any food or ingredient to instantly check if it's safe for your dog. When a dog profile is selected, results are personalized — factoring in their allergies, sensitivities, breed, age, and wellness goals.",
    question: "How do I use the Dog Ingredient Safety Scanner?",
  },
  "cat-scanner": {
    title: "Cat Ingredient Safety Scanner",
    about: "Type any food or ingredient to instantly check if it's safe for your cat. Cats have unique metabolic vulnerabilities — including sensitivity to lilies, essential oils, raw fish, and propylene glycol — that dogs don't share. When a cat profile is selected, results are personalised to their allergies, sensitivities, and wellness goals.",
    question: "How do I use the Cat Ingredient Safety Scanner?",
  },
  "dog-meals": {
    title: "Companion Meal Generator",
    about: "Select your dog's profile, choose a meal type, and tap Generate. The system assembles your dog's wellness protocol and sends it through the same AI generation engine that powers your own meals — but adapted for canine nutrition. Every recipe is screened through the Toxic Ingredient Firewall before you see it.",
    question: "How do I make a meal for my dog?",
  },
  "cat-meals": {
    title: "Companion Meal Generator",
    about: "Select your cat's profile, choose a meal type, and tap Generate. The system assembles your cat's wellness protocol and sends it through the same AI generation engine that powers your own meals — but adapted for feline nutrition. Every recipe is screened through the Toxic Ingredient Firewall before you see it.",
    question: "How do I make a meal for my cat?",
  },
} as const;

export type AskChefTopic = keyof typeof ASK_CHEF_TOPICS;

export const askChefTopicUrl = (topic: AskChefTopic) => `/coach-corner/home?topic=${topic}`;

export function readAskChefTopic(search: string): AskChefTopic | null {
  const value = new URLSearchParams(search).get("topic");
  return value && Object.prototype.hasOwnProperty.call(ASK_CHEF_TOPICS, value) ? value as AskChefTopic : null;
}
