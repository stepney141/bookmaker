export type BookListKind = "wish" | "stacked";

export type LibraryAvailability = "available" | "unavailable" | "unknown";

export type NdlDigitalAccess = "internet" | "soshin" | "kannai" | "none" | "unknown";

export type SearchLibraryFilter = "utokyo" | "sophia" | "neither";

export type SearchNdlDigitalFilter = "home" | "onsite";

export type SearchFilters = {
  readonly lists: readonly BookListKind[];
  readonly libraries: readonly SearchLibraryFilter[];
  readonly ndlDigital: readonly SearchNdlDigitalFilter[];
};

export type RemoteOrderAgeDirection = "larger_is_older" | "larger_is_newer" | "disabled";

export type RecommendationReason = "initial" | "manual" | "scheduled" | "source_changed" | "promote";

export type RecommendationSlot = "primary" | "secondary";

export type SourceBook = {
  readonly bookmeterUrl: string;
  readonly isbnOrAsin: string | null;
  readonly title: string;
  readonly author: string;
  readonly publisher: string;
  readonly publishedDate: string;
  readonly description: string;
  readonly inWish: boolean;
  readonly inStacked: boolean;
  readonly sophiaLibraryStatus: LibraryAvailability;
  readonly utokyoLibraryStatus: LibraryAvailability;
  readonly sophiaOpacUrl: string;
  readonly utokyoOpacUrl: string;
  readonly ndlDigitalAccess: NdlDigitalAccess;
  readonly ndlDigitalUrl: string;
  readonly wishRowid: number | null;
  readonly stackedRowid: number | null;
  readonly remoteRank: number;
  readonly remoteRankSource: BookListKind;
};

export type BookSnapshot = SourceBook & {
  readonly contentHash: string;
  readonly firstSeenAt: string;
  readonly lastSeenAt: string;
  readonly lastScanRunId: number;
};

export type ScoreContribution = {
  readonly id: string;
  readonly value: number;
  readonly weight: number;
  readonly weightedValue: number;
  readonly explanation: string;
};

export type RecommendationBook = SourceBook & {
  readonly score: number;
  readonly scoreBreakdown: readonly ScoreContribution[];
  readonly reasons: readonly string[];
};

export type RelatedBook = SourceBook & {
  readonly score: number;
  readonly reasons: readonly string[];
};

export type CurrentRecommendation = {
  readonly cycleId: number;
  readonly status: string;
  readonly reason: string;
  readonly createdAt: string;
  readonly primary: RecommendationBook | null;
  readonly secondaries: readonly RecommendationBook[];
  readonly relatedBooks: readonly RelatedBook[];
};

export type SearchResult = SourceBook & {
  readonly rank: number;
  readonly score: number;
  readonly reasons: readonly string[];
  readonly snippet: string;
};

export type LearningPathPlannerId = "anthropic" | "openai";

export type LearningPathPlannerInfo = {
  readonly id: LearningPathPlannerId;
  readonly label: string;
  readonly modelId: string;
};

export type LearningPathBook = SourceBook & {
  readonly reason: string;
};

export type LearningPathStage = {
  readonly title: string;
  readonly goal: string;
  readonly books: readonly LearningPathBook[];
};

export type LearningPath = {
  readonly id: string;
  readonly createdAt: string;
  readonly topic: string;
  readonly overview: string;
  readonly stages: readonly LearningPathStage[];
  readonly gaps: readonly string[];
  readonly planner: LearningPathPlannerInfo;
};

export type LearningPathSummary = {
  readonly id: string;
  readonly topic: string;
  readonly createdAt: string;
  readonly planner: LearningPathPlannerInfo;
};

export type AppSettings = {
  readonly recommendationDayOfWeek: number;
  readonly recommendationTime: string;
  readonly timezone: string;
  readonly primaryCount: number;
  readonly secondaryCount: number;
  readonly relatedCount: number;
  readonly searchResultCount: number;
  readonly remoteOrderAgeDirection: RemoteOrderAgeDirection;
};

export type RowOrderDiagnostics = {
  readonly tableName: BookListKind;
  readonly firstRows: readonly SourceOrderRow[];
  readonly lastRows: readonly SourceOrderRow[];
};

export type SourceOrderRow = {
  readonly rowid: number;
  readonly bookmeterUrl: string;
  readonly title: string;
  readonly author: string;
};
