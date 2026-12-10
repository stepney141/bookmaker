import type { BookListKind, SearchFilters, SearchLibraryFilter, SearchNdlDigitalFilter } from "@/types/api";

export const EMPTY_SEARCH_FILTERS: SearchFilters = { lists: [], libraries: [], ndlDigital: [] };

export function hasActiveSearchFilters(filters: SearchFilters): boolean {
  return filters.lists.length > 0 || filters.libraries.length > 0 || filters.ndlDigital.length > 0;
}

export function toggleListFilter(filters: SearchFilters, value: BookListKind): SearchFilters {
  return {
    ...filters,
    lists: filters.lists.includes(value) ? filters.lists.filter((item) => item !== value) : [...filters.lists, value]
  };
}

export function toggleLibraryFilter(filters: SearchFilters, value: SearchLibraryFilter): SearchFilters {
  if (value === "neither") {
    return {
      ...filters,
      libraries: filters.libraries.includes(value) ? [] : [value]
    };
  }

  const currentLibraries = filters.libraries.filter((item) => item !== "neither");
  return {
    ...filters,
    libraries: currentLibraries.includes(value)
      ? currentLibraries.filter((item) => item !== value)
      : [...currentLibraries, value]
  };
}

export function toggleNdlDigitalFilter(filters: SearchFilters, value: SearchNdlDigitalFilter): SearchFilters {
  return {
    ...filters,
    ndlDigital: filters.ndlDigital.includes(value)
      ? filters.ndlDigital.filter((item) => item !== value)
      : [...filters.ndlDigital, value]
  };
}
