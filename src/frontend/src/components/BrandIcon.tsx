/** Small interface symbols matching the site's colored outline icon treatment. */
export function BrandIcon({ name }: { name: "chart" | "students" | "questions" | "omissions" | "upload" | "search" }) {
  const paths = {
    chart: <><path d="m4 16 5-5 4 3 7-9" /><path d="M15 5h5v5" /><path d="M4 4v16h16" /></>,
    students: <><circle cx="9" cy="8" r="3" /><path d="M3 20v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6M18 14a5 5 0 0 1 3 4v2" /></>,
    questions: <><rect x="5" y="3" width="14" height="18" rx="3" /><path d="M9 8h6M9 12h6M9 16h3" /></>,
    omissions: <><rect x="4" y="4" width="16" height="16" rx="4" /><path d="M8 12h8" /></>,
    upload: <><path d="M12 15V3m-4 4 4-4 4 4M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" /></>,
    search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4 4" /></>,
  };
  return <span className={`brand-icon brand-icon--${name}`} aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg></span>;
}
