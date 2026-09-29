export type UserRole = 'student' | 'admin'

export interface Profile {
  id: string
  email: string
  full_name: string
  role: UserRole
  program: string | null
  created_at: string
}

export interface Announcement {
  id: string
  title: string
  content: string
  event_date: string | null
  created_at: string
}

export interface ResearchItem {
  id: string
  title: string
  abstract: string
  thesis_category: 'Undergraduate Nursing Thesis' | 'Master of Arts in Nursing Thesis' | 'Dissertation'
  location: string
  program: string
  year: number
  keywords: string[]
  author: string
  status: 'pending' | 'approved' | 'rejected'
  file_url: string | null
  created_at: string
}

export interface ResourceRequest {
  id: string
  student_id: string
  title: string
  resource_type: string
  details: string | null
  status: 'pending' | 'approved' | 'rejected' | 'fulfilled'
  admin_notes: string | null
  created_at: string
}

export interface LibraryResource {
  id: string
  title: string
  resource_type: 'book' | 'journal'
  author: string
  call_number: string | null
  copyright: string | null
  description: string | null
  total_copies: number
  available_copies: number
  created_at: string
}

export interface FeedbackReport {
  id: string
  student_id: string
  category: 'book_request' | 'journal_access' | 'repository_issue' | 'general_feedback' | 'bug_report'
  description: string
  status: 'new' | 'in_review' | 'resolved' | 'closed'
  admin_response: string | null
  created_at: string
  updated_at: string
  profiles: Pick<Profile, 'full_name' | 'program'> | null
}
