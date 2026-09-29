import { supabase } from '../lib/supabase'
import type {
  Announcement,
  LibraryResource,
  Profile,
  ResearchItem,
  ResourceRequest,
  FeedbackReport,
} from '../types/domain'

/**
 * PostgREST parses `or=(a.ilike.%x%,b.ilike.%x%)` as a filter expression, so
 * unescaped user input containing `,` `(` `)` or `.` can terminate the intended
 * clause and inject additional conditions. `%` and `_` are also LIKE wildcards,
 * which silently widens a search rather than matching the literal text.
 *
 * Exported for testing: see libraryService.test.ts.
 */
export const sanitizeSearchTerm = (value: string) =>
  value
    .replace(/[,().%_\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

export const announcementService = {
  async list() {
    const { data, error } = await supabase
      .from('announcements')
      .select('*')
      .order('created_at', { ascending: false })

    if (error) throw error
    return data as Announcement[]
  },
  async listRecent(limit = 5) {
    const { data, error } = await supabase
      .from('announcements')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit)

    if (error) throw error
    return data as Announcement[]
  },
  async create(payload: Pick<Announcement, 'title' | 'content' | 'event_date'>) {
    const { error } = await supabase.from('announcements').insert(payload)
    if (error) throw error
  },
  async update(id: string, payload: Pick<Announcement, 'title' | 'content' | 'event_date'>) {
    const { error } = await supabase.from('announcements').update(payload).eq('id', id)
    if (error) throw error
  },
  async remove(id: string) {
    const { error } = await supabase.from('announcements').delete().eq('id', id)
    if (error) throw error
  },
}

/**
 * Manages user accounts. The admin "Registered Students" page operates on
 * profiles, not on the legacy attendance_logs table.
 */
export const profileService = {
  async listRegisteredStudents() {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, full_name, email, role, program, created_at')
      .order('full_name', { ascending: true })

    if (error) throw error
    return data as Profile[]
  },
  async updateRegisteredStudent(
    id: string,
    payload: Partial<Pick<Profile, 'full_name' | 'role' | 'program'>>,
  ) {
    const { error } = await supabase.from('profiles').update(payload).eq('id', id)

    if (error) throw error
  },
  async removeRegisteredStudent(id: string) {
    const { error } = await supabase.from('profiles').delete().eq('id', id)

    if (error) throw error
  },
}

export const researchService = {
  async list(filters?: {
    program?: string
    year?: number
    query?: string
    status?: string
    thesisCategory?: ResearchItem['thesis_category']
  }) {
    let query = supabase.from('research_repository').select('*').order('created_at', { ascending: false })

    if (filters?.program) {
      query = query.eq('program', filters.program)
    }
    if (filters?.year) {
      query = query.eq('year', filters.year)
    }
    if (filters?.status) {
      query = query.eq('status', filters.status)
    }
    if (filters?.thesisCategory) {
      query = query.eq('thesis_category', filters.thesisCategory)
    }

    const term = filters?.query ? sanitizeSearchTerm(filters.query) : ''
    if (term) {
      query = query.or(`title.ilike.%${term}%,author.ilike.%${term}%,abstract.ilike.%${term}%`)
    }

    const { data, error } = await query
    if (error) throw error
    return data as ResearchItem[]
  },
  async create(payload: Omit<ResearchItem, 'id' | 'created_at'>) {
    const { error } = await supabase.from('research_repository').insert(payload)
    if (error) throw error
  },
  /** Bulk insert for Excel import -- one round trip instead of one per row. */
  async createMany(payloads: Omit<ResearchItem, 'id' | 'created_at'>[]) {
    if (payloads.length === 0) return
    const { error } = await supabase.from('research_repository').insert(payloads)
    if (error) throw error
  },
  async update(id: string, payload: Partial<Omit<ResearchItem, 'id' | 'created_at'>>) {
    const { error } = await supabase.from('research_repository').update(payload).eq('id', id)
    if (error) throw error
  },
  async remove(id: string) {
    const { error } = await supabase.from('research_repository').delete().eq('id', id)
    if (error) throw error
  },
}

export const requestService = {
  async listForCurrentUser() {
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) return []

    const { data, error } = await supabase
      .from('resource_requests')
      .select('*')
      .eq('student_id', user.id)
      .order('created_at', { ascending: false })

    if (error) throw error
    return data as ResourceRequest[]
  },
  async listAll() {
    const { data, error } = await supabase
      .from('resource_requests')
      .select('*, profiles(full_name, program)')
      .order('created_at', { ascending: false })

    if (error) throw error
    return data as (ResourceRequest & { profiles: { full_name: string; program: string | null } | null })[]
  },
  async countForCurrentUser() {
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) return 0

    const { count, error } = await supabase
      .from('resource_requests')
      .select('id', { count: 'exact', head: true })
      .eq('student_id', user.id)

    if (error) throw error
    return count ?? 0
  },
  async create(payload: Pick<ResourceRequest, 'title' | 'resource_type' | 'details'>) {
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) throw new Error('Not authenticated')

    const { error } = await supabase.from('resource_requests').insert({
      ...payload,
      student_id: user.id,
      status: 'pending',
    })

    if (error) throw error
  },
  /**
   * `adminNotes` is tri-state: a string replaces the note, `null` clears it, and
   * `undefined` leaves the existing note untouched. Previously an empty textarea
   * overwrote a meaningful note with a canned "Request approved by admin."
   */
  async updateStatus(
    id: string,
    status: ResourceRequest['status'],
    adminNotes?: string | null,
  ) {
    const patch: { status: ResourceRequest['status']; admin_notes?: string | null } = { status }

    if (adminNotes !== undefined) {
      patch.admin_notes = adminNotes
    }

    const { error } = await supabase.from('resource_requests').update(patch).eq('id', id)

    if (error) throw error
  },
  async remove(id: string) {
    const { error } = await supabase.from('resource_requests').delete().eq('id', id)
    if (error) throw error
  },
}

export const resourceService = {
  async list(filters?: {
    query?: string
    resourceType?: 'book' | 'journal' | ''
  }) {
    let query = supabase
      .from('library_resources')
      .select('*')
      .order('title', { ascending: true })

    if (filters?.resourceType) {
      query = query.eq('resource_type', filters.resourceType)
    }

    const term = filters?.query ? sanitizeSearchTerm(filters.query) : ''
    if (term) {
      query = query.or(
        `title.ilike.%${term}%,author.ilike.%${term}%,copyright.ilike.%${term}%,call_number.ilike.%${term}%`,
      )
    }

    const { data, error } = await query
    if (error) throw error
    return data as LibraryResource[]
  },
  async create(payload: Omit<LibraryResource, 'id' | 'created_at'>) {
    const { error } = await supabase.from('library_resources').insert(payload)
    if (error) throw error
  },
  /** Bulk insert for Excel import -- one round trip instead of one per row. */
  async createMany(payloads: Omit<LibraryResource, 'id' | 'created_at'>[]) {
    if (payloads.length === 0) return
    const { error } = await supabase.from('library_resources').insert(payloads)
    if (error) throw error
  },
  async update(id: string, payload: Partial<Omit<LibraryResource, 'id' | 'created_at'>>) {
    const { error } = await supabase.from('library_resources').update(payload).eq('id', id)
    if (error) throw error
  },
  async remove(id: string) {
    const { error } = await supabase.from('library_resources').delete().eq('id', id)
    if (error) throw error
  },
}

export const feedbackService = {
  async listForCurrentUser() {
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) return []

    const { data, error } = await supabase
      .from('feedback_reports')
      .select('*')
      .eq('student_id', user.id)
      .order('created_at', { ascending: false })

    if (error) throw error
    return data as FeedbackReport[]
  },
  async listAll() {
    const { data, error } = await supabase
      .from('feedback_reports')
      .select('*, profiles(full_name, program)')
      .order('created_at', { ascending: false })

    if (error) throw error
    return data as (FeedbackReport & { profiles: { full_name: string; program: string | null } | null })[]
  },
  async countForCurrentUser() {
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) return 0

    const { count, error } = await supabase
      .from('feedback_reports')
      .select('id', { count: 'exact', head: true })
      .eq('student_id', user.id)

    if (error) throw error
    return count ?? 0
  },
  async create(payload: {
    category: FeedbackReport['category']
    description: string
  }) {
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) throw new Error('Not authenticated')

    const baseInsertPayload = {
      ...payload,
      student_id: user.id,
      status: 'new' as const,
    }

    const tryInsert = async () => {
      const { error } = await supabase.from('feedback_reports').insert(baseInsertPayload)
      return error
    }

    let error = await tryInsert()

    if (error?.code === '23503') {
      const fallbackFullName =
        (typeof user.user_metadata?.full_name === 'string' && user.user_metadata.full_name.trim()) ||
        (user.email ? user.email.split('@')[0] : 'Student User')

      const { error: profileError } = await supabase.from('profiles').upsert(
        {
          id: user.id,
          email: user.email || `${user.id}@no-email.local`,
          full_name: fallbackFullName,
          role: 'student',
        },
        { onConflict: 'id' },
      )

      if (!profileError) {
        error = await tryInsert()
      }
    }

    if (error) throw new Error(error.message)
  },
  /**
   * `adminResponse` is tri-state: a string replaces the response, `null` clears
   * it, and `undefined` leaves the existing response untouched.
   */
  async updateStatus(
    id: string,
    status: FeedbackReport['status'],
    adminResponse?: string | null,
  ) {
    const patch: {
      status: FeedbackReport['status']
      admin_response?: string | null
      updated_at: string
    } = { status, updated_at: new Date().toISOString() }

    if (adminResponse !== undefined) {
      patch.admin_response = adminResponse
    }

    const { error } = await supabase.from('feedback_reports').update(patch).eq('id', id)

    if (error) throw error
  },
  async remove(id: string) {
    const { error } = await supabase.from('feedback_reports').delete().eq('id', id)

    if (error) throw error
  },
}
