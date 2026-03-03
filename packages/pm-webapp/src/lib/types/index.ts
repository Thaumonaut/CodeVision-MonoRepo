export interface Project {
  id: string;
  org_id: string;
  name: string;
  created_at: string;
}

export interface ProjectWithStats {
  id: string;
  org_id: string;
  name: string;
  created_at: string;
  chronicleCount: number;
  prdCount: number;
  activeHandoffCount: number;
  /** Distinct statuses across all documents in this project */
  statuses: string[];
  /** Aggregate status derived from highest-priority active status */
  aggregateStatus: string;
}

export interface DocumentRow {
  id: string;
  title: string;
  status: string;
  updated_at: string;
  author_id: string;
}

export interface Chronicle extends DocumentRow {
  project_id: string;
}

export interface PRD extends DocumentRow {
  project_id: string;
}
