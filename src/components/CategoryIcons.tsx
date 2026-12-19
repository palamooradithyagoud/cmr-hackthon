export type CategoryId =
  | "general"
  | "phones"
  | "metal-scrap"
  | "furniture"
  | "plastic"
  | "papers-books"
  | "electronics";

export interface CategoryItem {
  id: CategoryId;
  label: string;
  searchTerm: string;
}

export const ANGADI_CATEGORIES: CategoryItem[] = [
  { id: "general", label: "General", searchTerm: "general items" },
  { id: "metal-scrap", label: "Metal & Scrap", searchTerm: "metal & scrap" },
  { id: "furniture", label: "Furniture", searchTerm: "furniture" },
  { id: "plastic", label: "Plastic", searchTerm: "plastic" },
  { id: "papers-books", label: "Papers & Books", searchTerm: "papers & books" },
  { id: "electronics", label: "Electronics", searchTerm: "electronics" },
];

export const AUCTION_CATEGORIES: CategoryItem[] = [
  { id: "phones", label: "Phones", searchTerm: "phones" },
  { id: "metal-scrap", label: "Metals & Scrap", searchTerm: "metals & scrap" },
  { id: "furniture", label: "Furniture", searchTerm: "furniture" },
  { id: "plastic", label: "Plastic", searchTerm: "plastic" },
  { id: "papers-books", label: "Paper & Books", searchTerm: "paper & books" },
  { id: "electronics", label: "Electronics", searchTerm: "electronics" },
];

export function CategoryIcon({
  id,
  size = 26,
}: {
  id: CategoryId;
  size?: number;
}) {
  const props = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.65,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    className: "text-neutral-900",
    "aria-hidden": true as const,
  };

  switch (id) {
    case "general":
      return (
        <svg {...props}>
          <rect x="3.5" y="3.5" width="7" height="7" rx="1.75" />
          <rect x="13.5" y="3.5" width="7" height="7" rx="1.75" />
          <rect x="3.5" y="13.5" width="7" height="7" rx="1.75" />
          <rect x="13.5" y="13.5" width="7" height="7" rx="1.75" />
        </svg>
      );

    case "phones":
      return (
        <svg {...props}>
          <rect x="6.5" y="2.5" width="11" height="19" rx="2.2" />
          <path d="M10.5 5.5h3" />
          <circle cx="12" cy="18" r="0.6" fill="currentColor" stroke="none" />
        </svg>
      );

    case "metal-scrap":
      return (
        <svg {...props}>
          <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z" />
        </svg>
      );

    case "furniture":
      return (
        <svg {...props}>
          <path d="M5 10V7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v3" />
          <path d="M3 12a2 2 0 0 1 2-2h1a1 1 0 0 1 1 1v3h10v-3a1 1 0 0 1 1-1h1a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4Z" />
          <path d="M6 18v2" />
          <path d="M18 18v2" />
        </svg>
      );

    case "plastic":
      return (
        <svg {...props}>
          <rect x="9.5" y="2.5" width="5" height="2.5" rx="0.8" />
          <path d="M10 5v2.2L7.6 9.8A2 2 0 0 0 7 11.2v8.3a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2v-8.3a2 2 0 0 0-.6-1.4L14 7.2V5" />
          <path d="M7.2 13h9.6" />
          <path d="M7.2 16.5h9.6" />
        </svg>
      );

    case "papers-books":
      return (
        <svg {...props}>
          <path d="M2 5.5A2.5 2.5 0 0 1 4.5 3H9a3 3 0 0 1 3 3v14a2.5 2.5 0 0 0-2.5-2.5H4.5A2.5 2.5 0 0 1 2 15V5.5Z" />
          <path d="M22 5.5A2.5 2.5 0 0 0 19.5 3H15a3 3 0 0 0-3 3v14a2.5 2.5 0 0 1 2.5-2.5h5A2.5 2.5 0 0 0 22 15V5.5Z" />
        </svg>
      );

    case "electronics":
      return (
        <svg {...props}>
          <rect x="6" y="6" width="12" height="12" rx="2" />
          <rect x="9.5" y="9.5" width="5" height="5" rx="0.8" />
          <path d="M9 3v3" />
          <path d="M15 3v3" />
          <path d="M9 18v3" />
          <path d="M15 18v3" />
          <path d="M3 9h3" />
          <path d="M3 15h3" />
          <path d="M18 9h3" />
          <path d="M18 15h3" />
        </svg>
      );
  }
}
