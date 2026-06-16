/** Discover server categories (shared by settings + the Discover directory). */
export const SERVER_CATEGORIES: { value: string; label: string }[] = [
  { value: "", label: "Uncategorized" },
  { value: "gaming", label: "Gaming" },
  { value: "music", label: "Music" },
  { value: "education", label: "Education" },
  { value: "science-tech", label: "Science & Tech" },
  { value: "community", label: "Community" },
  { value: "art", label: "Art & Design" },
  { value: "business", label: "Business" },
  { value: "social", label: "Social" },
  { value: "other", label: "Other" },
];

export function categoryLabel(value: string | null | undefined): string | null {
  if (!value) return null;
  return SERVER_CATEGORIES.find((c) => c.value === value)?.label ?? value;
}
