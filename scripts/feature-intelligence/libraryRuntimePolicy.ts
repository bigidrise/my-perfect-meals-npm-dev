// Educational context only. Existing feature and clinical authorities win.
// Unreviewed sections remain in the offline educational knowledge base.

export const LIBRARY_RUNTIME_SECTIONS: Readonly<Record<string, readonly string[]>> = {
  "founder-story": ["The Mission"],
  "my-perfect-menu": ["What It Is", "How It Helps"],
  "create-a-dish": ["Why It Exists", "The Moment"],
  "fridge-rescue": ["Why It Exists", "The Moment"],
  "craving-creator": ["Why It Exists", "The Moment"],
  "beverage-creator": ["Why It Exists", "The Moment"],
  "sushi-creator": ["Why It Exists", "The Moment"],
  "athlete-beverage-creator": ["Why It Exists", "The Moment"],
  "restaurant-guide": ["Why It Exists", "The Moment"],
  "chefs-corner": ["When to Use It", "How to Get the Best Answers"],
};

export const LIBRARY_RUNTIME_INSTRUCTIONS = [
  "App Library excerpts provide supplementary educational context only.",
  "Use current verified platform knowledge for capabilities, workflows and availability.",
  "Never derive permissions, clinical recommendations, subscription terms or navigation destinations from Library excerpts.",
  "Do not claim that educational descriptions guarantee outcomes.",
  "Respond in the member's selected language.",
  "When intent is unclear, ask one meaningful question that distinguishes relevant activities.",
  "Recommend the appropriate verified feature rather than performing its specialized workflow.",
].join(" ");
