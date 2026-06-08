export const FILTER_IDS = {
  ALL: "all",
  HAS_EMAIL: "has_email",
  NO_EMAIL: "no_email",
  HAS_WEBSITE: "has_website",
  HAS_COMPANY: "has_company",
};

export function applyFilter(users, filterId) {
  switch (filterId) {
    case FILTER_IDS.HAS_EMAIL:
      return users.filter((u) => u.hasEmail);
    case FILTER_IDS.NO_EMAIL:
      return users.filter((u) => !u.hasEmail);
    case FILTER_IDS.HAS_WEBSITE:
      return users.filter((u) => u.blog);
    case FILTER_IDS.HAS_COMPANY:
      return users.filter((u) => u.company && u.company !== "No Company");
    default:
      return users;
  }
}

export function sortUsers(users, sortBy) {
  const list = [...users];
  switch (sortBy) {
    case "contributions_desc":
      return list.sort(
        (a, b) => (b.totalContributions || 0) - (a.totalContributions || 0)
      );
    case "name_asc":
      return list.sort((a, b) =>
        (a.login || "").localeCompare(b.login || "", undefined, {
          sensitivity: "base",
        })
      );
    case "email_first":
      return list.sort((a, b) => {
        if (a.hasEmail !== b.hasEmail) return b.hasEmail - a.hasEmail;
        return (a.login || "").localeCompare(b.login || "");
      });
    default:
      return list;
  }
}
