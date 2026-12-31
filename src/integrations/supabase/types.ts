export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      admin_activity_seen: {
        Row: {
          league_id: string
          seen_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          league_id: string
          seen_at?: string
          user_id: string
        }
        Update: {
          league_id?: string
          seen_at?: string
          user_id?: string
        }
        Relationships: []
      }
      admin_message_log: {
        Row: {
          id: string
          sent_at: string
          sent_by: string | null
          template: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          sent_at?: string
          sent_by?: string | null
          template: string
          user_id: string
        }
        Update: {
          id?: string
          sent_at?: string
          sent_by?: string | null
          template?: string
          user_id?: string
        }
        Relationships: []
      }
      analytics_events: {
        Row: {
          created_at: string
          duration_ms: number | null
          event_type: string
          id: number
          path: string | null
          referrer: string | null
          session_id: string
          user_agent: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          duration_ms?: number | null
          event_type: string
          id?: number
          path?: string | null
          referrer?: string | null
          session_id: string
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string
          duration_ms?: number | null
          event_type?: string
          id?: number
          path?: string | null
          referrer?: string | null
          session_id?: string
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      audit_log: {
        Row: {
          action: string
          actor_id: string | null
          actor_label: string | null
          created_at: string
          id: number
          metadata: Json | null
          new_data: Json | null
          old_data: Json | null
          row_id: string | null
          table_name: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          actor_label?: string | null
          created_at?: string
          id?: number
          metadata?: Json | null
          new_data?: Json | null
          old_data?: Json | null
          row_id?: string | null
          table_name: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_label?: string | null
          created_at?: string
          id?: number
          metadata?: Json | null
          new_data?: Json | null
          old_data?: Json | null
          row_id?: string | null
          table_name?: string
        }
        Relationships: []
      }
      briefing_raised_hands: {
        Row: {
          division_id: string
          raised_at: string
          server_key: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          division_id: string
          raised_at?: string
          server_key?: string
          user_id: string
        }
        Update: {
          division_id?: string
          raised_at?: string
          server_key?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "briefing_raised_hands_division_id_fkey"
            columns: ["division_id"]
            isOneToOne: false
            referencedRelation: "divisions"
            referencedColumns: ["id"]
          },
        ]
      }
      briefing_removals: {
        Row: {
          division_id: string
          removed_at: string
          server_key: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          division_id: string
          removed_at?: string
          server_key: string
          user_id: string
        }
        Update: {
          division_id?: string
          removed_at?: string
          server_key?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "briefing_removals_division_id_fkey"
            columns: ["division_id"]
            isOneToOne: false
            referencedRelation: "divisions"
            referencedColumns: ["id"]
          },
        ]
      }
      broadcast_live_state: {
        Row: {
          announced_at: string | null
          created_at: string
          discord_message_id: string | null
          id: string
          is_live: boolean
          last_ended_at: string | null
          last_title: string | null
          last_video_id: string | null
          manual_enabled: boolean
          manual_title: string | null
          manual_video_id: string | null
          platform: string
          scheduled_start_at: string | null
          started_at: string | null
          title: string | null
          upcoming_announced_at: string | null
          upcoming_announced_video_id: string | null
          upcoming_discord_message_id: string | null
          upcoming_title: string | null
          upcoming_video_id: string | null
          updated_at: string
          video_id: string | null
        }
        ComputedFields: never
        Insert: {
          announced_at?: string | null
          created_at?: string
          discord_message_id?: string | null
          id?: string
          is_live?: boolean
          last_ended_at?: string | null
          last_title?: string | null
          last_video_id?: string | null
          manual_enabled?: boolean
          manual_title?: string | null
          manual_video_id?: string | null
          platform: string
          scheduled_start_at?: string | null
          started_at?: string | null
          title?: string | null
          upcoming_announced_at?: string | null
          upcoming_announced_video_id?: string | null
          upcoming_discord_message_id?: string | null
          upcoming_title?: string | null
          upcoming_video_id?: string | null
          updated_at?: string
          video_id?: string | null
        }
        Update: {
          announced_at?: string | null
          created_at?: string
          discord_message_id?: string | null
          id?: string
          is_live?: boolean
          last_ended_at?: string | null
          last_title?: string | null
          last_video_id?: string | null
          manual_enabled?: boolean
          manual_title?: string | null
          manual_video_id?: string | null
          platform?: string
          scheduled_start_at?: string | null
          started_at?: string | null
          title?: string | null
          upcoming_announced_at?: string | null
          upcoming_announced_video_id?: string | null
          upcoming_discord_message_id?: string | null
          upcoming_title?: string | null
          upcoming_video_id?: string | null
          updated_at?: string
          video_id?: string | null
        }
        Relationships: []
      }
      chat_group_members: {
        Row: {
          group_id: string
          joined_at: string
          last_read_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          group_id: string
          joined_at?: string
          last_read_at?: string
          user_id: string
        }
        Update: {
          group_id?: string
          joined_at?: string
          last_read_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_group_members_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "chat_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_groups: {
        Row: {
          created_at: string
          created_by: string
          id: string
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          id?: string
          name: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string
          id?: string
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      coach_availability: {
        Row: {
          coach_user_id: string
          created_at: string
          end_time: string
          id: string
          specific_date: string | null
          start_time: string
          updated_at: string
          weekday: number | null
        }
        ComputedFields: never
        Insert: {
          coach_user_id: string
          created_at?: string
          end_time: string
          id?: string
          specific_date?: string | null
          start_time: string
          updated_at?: string
          weekday?: number | null
        }
        Update: {
          coach_user_id?: string
          created_at?: string
          end_time?: string
          id?: string
          specific_date?: string | null
          start_time?: string
          updated_at?: string
          weekday?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "coach_availability_coach_user_id_fkey"
            columns: ["coach_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      coach_profiles: {
        Row: {
          achievements: string[]
          active: boolean
          bio: string | null
          created_at: string
          specialties: string[]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          achievements?: string[]
          active?: boolean
          bio?: string | null
          created_at?: string
          specialties?: string[]
          updated_at?: string
          user_id: string
        }
        Update: {
          achievements?: string[]
          active?: boolean
          bio?: string | null
          created_at?: string
          specialties?: string[]
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "coach_profiles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      coaching_bookings: {
        Row: {
          amount_dkk: number | null
          coach_notified_channel_id: string | null
          coach_notified_message_id: string | null
          coach_user_id: string
          created_at: string
          discord_channel_id: string | null
          duration_minutes: number
          extra_info: string | null
          focus_points: string[]
          id: string
          layout: string | null
          paid_at: string | null
          rating_request_sent_at: string | null
          rejection_reason: string | null
          reminder_sent_at: string | null
          starts_at: string
          status: Database["public"]["Enums"]["coaching_booking_status"]
          stripe_payment_intent_id: string | null
          stripe_session_id: string | null
          track: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_dkk?: number | null
          coach_notified_channel_id?: string | null
          coach_notified_message_id?: string | null
          coach_user_id: string
          created_at?: string
          discord_channel_id?: string | null
          duration_minutes: number
          extra_info?: string | null
          focus_points?: string[]
          id?: string
          layout?: string | null
          paid_at?: string | null
          rating_request_sent_at?: string | null
          rejection_reason?: string | null
          reminder_sent_at?: string | null
          starts_at: string
          status?: Database["public"]["Enums"]["coaching_booking_status"]
          stripe_payment_intent_id?: string | null
          stripe_session_id?: string | null
          track: string
          updated_at?: string
          user_id: string
        }
        Update: {
          amount_dkk?: number | null
          coach_notified_channel_id?: string | null
          coach_notified_message_id?: string | null
          coach_user_id?: string
          created_at?: string
          discord_channel_id?: string | null
          duration_minutes?: number
          extra_info?: string | null
          focus_points?: string[]
          id?: string
          layout?: string | null
          paid_at?: string | null
          rating_request_sent_at?: string | null
          rejection_reason?: string | null
          reminder_sent_at?: string | null
          starts_at?: string
          status?: Database["public"]["Enums"]["coaching_booking_status"]
          stripe_payment_intent_id?: string | null
          stripe_session_id?: string | null
          track?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "coaching_bookings_coach_user_id_fkey"
            columns: ["coach_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coaching_bookings_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      coaching_ratings: {
        Row: {
          booking_id: string
          coach_user_id: string
          comment: string | null
          created_at: string
          id: string
          rater_user_id: string
          stars: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          coach_user_id: string
          comment?: string | null
          created_at?: string
          id?: string
          rater_user_id: string
          stars: number
          updated_at?: string
        }
        Update: {
          booking_id?: string
          coach_user_id?: string
          comment?: string | null
          created_at?: string
          id?: string
          rater_user_id?: string
          stars?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "coaching_ratings_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: true
            referencedRelation: "coaching_bookings"
            referencedColumns: ["id"]
          },
        ]
      }
      device_tokens: {
        Row: {
          created_at: string
          id: string
          last_used_at: string | null
          name: string | null
          token_hash: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          last_used_at?: string | null
          name?: string | null
          token_hash: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          last_used_at?: string | null
          name?: string | null
          token_hash?: string
          user_id?: string
        }
        Relationships: []
      }
      direct_messages: {
        Row: {
          body: string
          created_at: string
          id: string
          read_at: string | null
          recipient_id: string
          sender_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          id?: string
          read_at?: string | null
          recipient_id: string
          sender_id: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          read_at?: string | null
          recipient_id?: string
          sender_id?: string
        }
        Relationships: []
      }
      discord_hosted_sessions: {
        Row: {
          channel_id: string
          created_at: string
          delete_at: string
          id: string
          message_id: string
        }
        ComputedFields: never
        Insert: {
          channel_id: string
          created_at?: string
          delete_at: string
          id?: string
          message_id: string
        }
        Update: {
          channel_id?: string
          created_at?: string
          delete_at?: string
          id?: string
          message_id?: string
        }
        Relationships: []
      }
      discord_member_role_strips: {
        Row: {
          discord_user_id: string
          error: string | null
          joined_at: string
          processed_at: string
          removed_role: boolean
        }
        ComputedFields: never
        Insert: {
          discord_user_id: string
          error?: string | null
          joined_at: string
          processed_at?: string
          removed_role?: boolean
        }
        Update: {
          discord_user_id?: string
          error?: string | null
          joined_at?: string
          processed_at?: string
          removed_role?: boolean
        }
        Relationships: []
      }
      division_absences: {
        Row: {
          created_at: string
          division_id: string
          id: string
          reason: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          division_id: string
          id?: string
          reason?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          division_id?: string
          id?: string
          reason?: string | null
          user_id?: string
        }
        Relationships: []
      }
      division_lobbies: {
        Row: {
          am_lobby_code: string | null
          am_lobby_password: string | null
          am_server_name: string | null
          division_id: string
          lobby_code: string | null
          lobby_password: string | null
          server_name: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          am_lobby_code?: string | null
          am_lobby_password?: string | null
          am_server_name?: string | null
          division_id: string
          lobby_code?: string | null
          lobby_password?: string | null
          server_name?: string | null
          updated_at?: string
        }
        Update: {
          am_lobby_code?: string | null
          am_lobby_password?: string | null
          am_server_name?: string | null
          division_id?: string
          lobby_code?: string | null
          lobby_password?: string | null
          server_name?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      division_poll_votes: {
        Row: {
          created_at: string
          division_id: string
          option_index: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          division_id: string
          option_index: number
          user_id: string
        }
        Update: {
          created_at?: string
          division_id?: string
          option_index?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "division_poll_votes_division_id_fkey"
            columns: ["division_id"]
            isOneToOne: false
            referencedRelation: "divisions"
            referencedColumns: ["id"]
          },
        ]
      }
      division_practice_sessions: {
        Row: {
          created_at: string
          division_id: string
          has_qualifying: boolean
          has_race: boolean
          id: string
          lobby_code: string | null
          lobby_password: string | null
          practice_minutes: number | null
          qualifying_minutes: number | null
          race_minutes: number | null
          server_key: string | null
          server_name: string | null
          settings: NonNullable<Json>
          starts_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          division_id: string
          has_qualifying?: boolean
          has_race?: boolean
          id?: string
          lobby_code?: string | null
          lobby_password?: string | null
          practice_minutes?: number | null
          qualifying_minutes?: number | null
          race_minutes?: number | null
          server_key?: string | null
          server_name?: string | null
          settings?: NonNullable<Json>
          starts_at?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          division_id?: string
          has_qualifying?: boolean
          has_race?: boolean
          id?: string
          lobby_code?: string | null
          lobby_password?: string | null
          practice_minutes?: number | null
          qualifying_minutes?: number | null
          race_minutes?: number | null
          server_key?: string | null
          server_name?: string | null
          settings?: NonNullable<Json>
          starts_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "division_practice_sessions_division_id_fkey"
            columns: ["division_id"]
            isOneToOne: false
            referencedRelation: "divisions"
            referencedColumns: ["id"]
          },
        ]
      }
      division_replays: {
        Row: {
          created_at: string
          division_id: string
          file_name: string
          id: string
          path: string
          server: string
          size_bytes: number | null
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          division_id: string
          file_name: string
          id?: string
          path: string
          server: string
          size_bytes?: number | null
          uploaded_by?: string | null
        }
        Update: {
          created_at?: string
          division_id?: string
          file_name?: string
          id?: string
          path?: string
          server?: string
          size_bytes?: number | null
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "division_replays_division_id_fkey"
            columns: ["division_id"]
            isOneToOne: false
            referencedRelation: "divisions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "division_replays_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      division_reserve_offers: {
        Row: {
          absentee_user_id: string
          car_class: string
          created_at: string
          division_id: string
          driver_category: string
          expires_at: string
          id: string
          offered_user_id: string
          responded_at: string | null
          status: Database["public"]["Enums"]["reserve_offer_status"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          absentee_user_id: string
          car_class: string
          created_at?: string
          division_id: string
          driver_category: string
          expires_at: string
          id?: string
          offered_user_id: string
          responded_at?: string | null
          status?: Database["public"]["Enums"]["reserve_offer_status"]
          updated_at?: string
        }
        Update: {
          absentee_user_id?: string
          car_class?: string
          created_at?: string
          division_id?: string
          driver_category?: string
          expires_at?: string
          id?: string
          offered_user_id?: string
          responded_at?: string | null
          status?: Database["public"]["Enums"]["reserve_offer_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "division_reserve_offers_division_id_fkey"
            columns: ["division_id"]
            isOneToOne: false
            referencedRelation: "divisions"
            referencedColumns: ["id"]
          },
        ]
      }
      division_track_secrets: {
        Row: {
          division_id: string
          layout: string | null
          track: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          division_id: string
          layout?: string | null
          track: string
          updated_at?: string
        }
        Update: {
          division_id?: string
          layout?: string | null
          track?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "division_track_secrets_division_id_fkey"
            columns: ["division_id"]
            isOneToOne: true
            referencedRelation: "divisions"
            referencedColumns: ["id"]
          },
        ]
      }
      divisions: {
        Row: {
          am_race_date: string | null
          car_class: string | null
          created_at: string
          driver_category: string | null
          id: string
          image_url: string | null
          layout: string | null
          league_id: string
          name: string
          poll_closes_at: string | null
          poll_opens_at: string | null
          poll_options: Json | null
          protest_open_delay_hours: number | null
          protest_window_hours: number | null
          race_date: string | null
          server_started_at: string | null
          settings: NonNullable<Json>
          sort_order: number | null
          tba_reveal_at: string | null
          track: string | null
          track_mode: string
          track_resolved_at: string | null
        }
        ComputedFields: never
        Insert: {
          am_race_date?: string | null
          car_class?: string | null
          created_at?: string
          driver_category?: string | null
          id?: string
          image_url?: string | null
          layout?: string | null
          league_id: string
          name: string
          poll_closes_at?: string | null
          poll_opens_at?: string | null
          poll_options?: Json | null
          protest_open_delay_hours?: number | null
          protest_window_hours?: number | null
          race_date?: string | null
          server_started_at?: string | null
          settings?: NonNullable<Json>
          sort_order?: number | null
          tba_reveal_at?: string | null
          track?: string | null
          track_mode?: string
          track_resolved_at?: string | null
        }
        Update: {
          am_race_date?: string | null
          car_class?: string | null
          created_at?: string
          driver_category?: string | null
          id?: string
          image_url?: string | null
          layout?: string | null
          league_id?: string
          name?: string
          poll_closes_at?: string | null
          poll_opens_at?: string | null
          poll_options?: Json | null
          protest_open_delay_hours?: number | null
          protest_window_hours?: number | null
          race_date?: string | null
          server_started_at?: string | null
          settings?: NonNullable<Json>
          sort_order?: number | null
          tba_reveal_at?: string | null
          track?: string | null
          track_mode?: string
          track_resolved_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "divisions_league_id_fkey"
            columns: ["league_id"]
            isOneToOne: false
            referencedRelation: "leagues"
            referencedColumns: ["id"]
          },
        ]
      }
      donations: {
        Row: {
          amount_dkk: number
          created_at: string
          created_by: string | null
          discord_posted_at: string | null
          donated_at: string
          environment: string | null
          id: string
          note: string | null
          refunded_amount_dkk: number | null
          refunded_at: string | null
          source: string
          stripe_payment_intent_id: string | null
          stripe_refund_id: string | null
          stripe_session_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_dkk: number
          created_at?: string
          created_by?: string | null
          discord_posted_at?: string | null
          donated_at?: string
          environment?: string | null
          id?: string
          note?: string | null
          refunded_amount_dkk?: number | null
          refunded_at?: string | null
          source?: string
          stripe_payment_intent_id?: string | null
          stripe_refund_id?: string | null
          stripe_session_id?: string | null
          user_id: string
        }
        Update: {
          amount_dkk?: number
          created_at?: string
          created_by?: string | null
          discord_posted_at?: string | null
          donated_at?: string
          environment?: string | null
          id?: string
          note?: string | null
          refunded_amount_dkk?: number | null
          refunded_at?: string | null
          source?: string
          stripe_payment_intent_id?: string | null
          stripe_refund_id?: string | null
          stripe_session_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "donations_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      email_send_log: {
        Row: {
          created_at: string
          error_message: string | null
          id: string
          message_id: string | null
          metadata: Json | null
          recipient_email: string
          status: string
          template_name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error_message?: string | null
          id?: string
          message_id?: string | null
          metadata?: Json | null
          recipient_email: string
          status: string
          template_name: string
        }
        Update: {
          created_at?: string
          error_message?: string | null
          id?: string
          message_id?: string | null
          metadata?: Json | null
          recipient_email?: string
          status?: string
          template_name?: string
        }
        Relationships: []
      }
      email_send_state: {
        Row: {
          auth_email_ttl_minutes: number
          batch_size: number
          id: number
          retry_after_until: string | null
          send_delay_ms: number
          transactional_email_ttl_minutes: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          auth_email_ttl_minutes?: number
          batch_size?: number
          id?: number
          retry_after_until?: string | null
          send_delay_ms?: number
          transactional_email_ttl_minutes?: number
          updated_at?: string
        }
        Update: {
          auth_email_ttl_minutes?: number
          batch_size?: number
          id?: number
          retry_after_until?: string | null
          send_delay_ms?: number
          transactional_email_ttl_minutes?: number
          updated_at?: string
        }
        Relationships: []
      }
      email_unsubscribe_tokens: {
        Row: {
          created_at: string
          email: string
          id: string
          token: string
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          token: string
          used_at?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          token?: string
          used_at?: string | null
        }
        Relationships: []
      }
      entries: {
        Row: {
          car_class: string
          car_model: string | null
          car_number: number | null
          created_at: string
          division_id: string | null
          driver_category: string
          driver_name: string
          id: string
          league_id: string | null
          team_id: string | null
          user_id: string
          waitlist: boolean
          withdrawn_at: string | null
        }
        ComputedFields: never
        Insert: {
          car_class: string
          car_model?: string | null
          car_number?: number | null
          created_at?: string
          division_id?: string | null
          driver_category: string
          driver_name: string
          id?: string
          league_id?: string | null
          team_id?: string | null
          user_id: string
          waitlist?: boolean
          withdrawn_at?: string | null
        }
        Update: {
          car_class?: string
          car_model?: string | null
          car_number?: number | null
          created_at?: string
          division_id?: string | null
          driver_category?: string
          driver_name?: string
          id?: string
          league_id?: string | null
          team_id?: string | null
          user_id?: string
          waitlist?: boolean
          withdrawn_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "entries_division_id_fkey"
            columns: ["division_id"]
            isOneToOne: false
            referencedRelation: "divisions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entries_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      feedback: {
        Row: {
          admin_notes: string | null
          created_at: string
          id: string
          message: string
          status: string
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          admin_notes?: string | null
          created_at?: string
          id?: string
          message: string
          status?: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          admin_notes?: string | null
          created_at?: string
          id?: string
          message?: string
          status?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      fin_accounts: {
        Row: {
          active: boolean
          code: string
          created_at: string
          is_system: boolean
          name: string
          type: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code: string
          created_at?: string
          is_system?: boolean
          name: string
          type: string
        }
        Update: {
          active?: boolean
          code?: string
          created_at?: string
          is_system?: boolean
          name?: string
          type?: string
        }
        Relationships: []
      }
      fin_approvals: {
        Row: {
          approver_id: string
          approver_name: string
          created_at: string
          decision: string
          document_id: string | null
          id: string
          meeting_date: string | null
          note: string | null
          subject_id: string
          subject_type: string
        }
        ComputedFields: never
        Insert: {
          approver_id: string
          approver_name: string
          created_at?: string
          decision: string
          document_id?: string | null
          id?: string
          meeting_date?: string | null
          note?: string | null
          subject_id: string
          subject_type: string
        }
        Update: {
          approver_id?: string
          approver_name?: string
          created_at?: string
          decision?: string
          document_id?: string | null
          id?: string
          meeting_date?: string | null
          note?: string | null
          subject_id?: string
          subject_type?: string
        }
        Relationships: []
      }
      fin_audit_log: {
        Row: {
          action: string
          actor_id: string | null
          actor_label: string | null
          created_at: string
          details: Json | null
          id: number
          subject_id: string | null
          subject_type: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          actor_label?: string | null
          created_at?: string
          details?: Json | null
          id?: number
          subject_id?: string | null
          subject_type?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_label?: string | null
          created_at?: string
          details?: Json | null
          id?: number
          subject_id?: string | null
          subject_type?: string | null
        }
        Relationships: []
      }
      fin_backup_runs: {
        Row: {
          checks: Json | null
          destination: string | null
          error: string | null
          file_count: number | null
          finished_at: string | null
          id: string
          kind: string
          row_counts: Json | null
          size_bytes: number | null
          started_at: string
          started_by: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          checks?: Json | null
          destination?: string | null
          error?: string | null
          file_count?: number | null
          finished_at?: string | null
          id?: string
          kind: string
          row_counts?: Json | null
          size_bytes?: number | null
          started_at?: string
          started_by?: string | null
          status?: string
        }
        Update: {
          checks?: Json | null
          destination?: string | null
          error?: string | null
          file_count?: number | null
          finished_at?: string | null
          id?: string
          kind?: string
          row_counts?: Json | null
          size_bytes?: number | null
          started_at?: string
          started_by?: string | null
          status?: string
        }
        Relationships: []
      }
      fin_bank_accounts: {
        Row: {
          account_code: string
          account_number: string | null
          created_at: string
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          account_code?: string
          account_number?: string | null
          created_at?: string
          id?: string
          name: string
        }
        Update: {
          account_code?: string
          account_number?: string | null
          created_at?: string
          id?: string
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "fin_bank_accounts_account_code_fkey"
            columns: ["account_code"]
            isOneToOne: false
            referencedRelation: "fin_accounts"
            referencedColumns: ["code"]
          },
        ]
      }
      fin_bank_imports: {
        Row: {
          bank_account_id: string
          created_at: string
          document_id: string | null
          filename: string
          id: string
          imported_by: string | null
          row_count: number
          statement_balance_minor: number | null
          statement_date: string | null
        }
        ComputedFields: never
        Insert: {
          bank_account_id: string
          created_at?: string
          document_id?: string | null
          filename: string
          id?: string
          imported_by?: string | null
          row_count?: number
          statement_balance_minor?: number | null
          statement_date?: string | null
        }
        Update: {
          bank_account_id?: string
          created_at?: string
          document_id?: string | null
          filename?: string
          id?: string
          imported_by?: string | null
          row_count?: number
          statement_balance_minor?: number | null
          statement_date?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fin_bank_imports_bank_account_id_fkey"
            columns: ["bank_account_id"]
            isOneToOne: false
            referencedRelation: "fin_bank_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fin_bank_imports_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "fin_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      fin_bank_statements: {
        Row: {
          balance_minor: number
          bank_account_id: string
          created_at: string
          created_by: string | null
          document_id: string | null
          id: string
          statement_date: string
        }
        ComputedFields: never
        Insert: {
          balance_minor: number
          bank_account_id: string
          created_at?: string
          created_by?: string | null
          document_id?: string | null
          id?: string
          statement_date: string
        }
        Update: {
          balance_minor?: number
          bank_account_id?: string
          created_at?: string
          created_by?: string | null
          document_id?: string | null
          id?: string
          statement_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "fin_bank_statements_bank_account_id_fkey"
            columns: ["bank_account_id"]
            isOneToOne: false
            referencedRelation: "fin_bank_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fin_bank_statements_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "fin_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      fin_bank_transactions: {
        Row: {
          amount_minor: number
          balance_after_minor: number | null
          bank_account_id: string
          bank_tx_id: string | null
          booked_on: string
          created_at: string
          dedupe_key: string
          id: string
          import_id: string | null
          journal_entry_id: string | null
          note: string | null
          status: string
          suspected_duplicate_of: string | null
          text: string
        }
        ComputedFields: never
        Insert: {
          amount_minor: number
          balance_after_minor?: number | null
          bank_account_id: string
          bank_tx_id?: string | null
          booked_on: string
          created_at?: string
          dedupe_key: string
          id?: string
          import_id?: string | null
          journal_entry_id?: string | null
          note?: string | null
          status?: string
          suspected_duplicate_of?: string | null
          text?: string
        }
        Update: {
          amount_minor?: number
          balance_after_minor?: number | null
          bank_account_id?: string
          bank_tx_id?: string | null
          booked_on?: string
          created_at?: string
          dedupe_key?: string
          id?: string
          import_id?: string | null
          journal_entry_id?: string | null
          note?: string | null
          status?: string
          suspected_duplicate_of?: string | null
          text?: string
        }
        Relationships: [
          {
            foreignKeyName: "fin_bank_transactions_bank_account_id_fkey"
            columns: ["bank_account_id"]
            isOneToOne: false
            referencedRelation: "fin_bank_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fin_bank_transactions_import_id_fkey"
            columns: ["import_id"]
            isOneToOne: false
            referencedRelation: "fin_bank_imports"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fin_bank_transactions_journal_entry_id_fkey"
            columns: ["journal_entry_id"]
            isOneToOne: false
            referencedRelation: "fin_journal_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      fin_bill_payments: {
        Row: {
          amount_minor: number
          bank_transaction_id: string | null
          bill_id: string
          created_at: string
          created_by: string | null
          id: string
          journal_entry_id: string | null
          paid_on: string
        }
        ComputedFields: never
        Insert: {
          amount_minor: number
          bank_transaction_id?: string | null
          bill_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          journal_entry_id?: string | null
          paid_on: string
        }
        Update: {
          amount_minor?: number
          bank_transaction_id?: string | null
          bill_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          journal_entry_id?: string | null
          paid_on?: string
        }
        Relationships: [
          {
            foreignKeyName: "fin_bill_payments_bank_transaction_id_fkey"
            columns: ["bank_transaction_id"]
            isOneToOne: false
            referencedRelation: "fin_bank_transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fin_bill_payments_bill_id_fkey"
            columns: ["bill_id"]
            isOneToOne: false
            referencedRelation: "fin_bills"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fin_bill_payments_journal_entry_id_fkey"
            columns: ["journal_entry_id"]
            isOneToOne: false
            referencedRelation: "fin_journal_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      fin_bills: {
        Row: {
          amount_dkk_minor: number
          amount_minor: number
          created_at: string
          created_by: string | null
          currency: string
          description: string | null
          document_ids: string[]
          due_date: string | null
          expense_account_code: string
          fx_rate: number | null
          fx_source: string | null
          id: string
          invoice_date: string
          journal_entry_id: string | null
          paid_by: string
          private_person_name: string | null
          supplier: string
        }
        ComputedFields: never
        Insert: {
          amount_dkk_minor: number
          amount_minor: number
          created_at?: string
          created_by?: string | null
          currency?: string
          description?: string | null
          document_ids?: string[]
          due_date?: string | null
          expense_account_code: string
          fx_rate?: number | null
          fx_source?: string | null
          id?: string
          invoice_date: string
          journal_entry_id?: string | null
          paid_by?: string
          private_person_name?: string | null
          supplier: string
        }
        Update: {
          amount_dkk_minor?: number
          amount_minor?: number
          created_at?: string
          created_by?: string | null
          currency?: string
          description?: string | null
          document_ids?: string[]
          due_date?: string | null
          expense_account_code?: string
          fx_rate?: number | null
          fx_source?: string | null
          id?: string
          invoice_date?: string
          journal_entry_id?: string | null
          paid_by?: string
          private_person_name?: string | null
          supplier?: string
        }
        Relationships: [
          {
            foreignKeyName: "fin_bills_expense_account_code_fkey"
            columns: ["expense_account_code"]
            isOneToOne: false
            referencedRelation: "fin_accounts"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "fin_bills_journal_entry_id_fkey"
            columns: ["journal_entry_id"]
            isOneToOne: false
            referencedRelation: "fin_journal_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      fin_category_rules: {
        Row: {
          account_code: string
          active: boolean
          approved_at: string | null
          approved_by: string | null
          category: string
          created_at: string
          created_by: string | null
          environment: string | null
          id: string
          match_key: string | null
          match_type: string
          match_value: string
          name: string
          note: string | null
          priority: number
        }
        ComputedFields: never
        Insert: {
          account_code: string
          active?: boolean
          approved_at?: string | null
          approved_by?: string | null
          category: string
          created_at?: string
          created_by?: string | null
          environment?: string | null
          id?: string
          match_key?: string | null
          match_type: string
          match_value: string
          name: string
          note?: string | null
          priority?: number
        }
        Update: {
          account_code?: string
          active?: boolean
          approved_at?: string | null
          approved_by?: string | null
          category?: string
          created_at?: string
          created_by?: string | null
          environment?: string | null
          id?: string
          match_key?: string | null
          match_type?: string
          match_value?: string
          name?: string
          note?: string | null
          priority?: number
        }
        Relationships: [
          {
            foreignKeyName: "fin_category_rules_account_code_fkey"
            columns: ["account_code"]
            isOneToOne: false
            referencedRelation: "fin_accounts"
            referencedColumns: ["code"]
          },
        ]
      }
      fin_documents: {
        Row: {
          ai_extraction: Json | null
          created_at: string
          description: string | null
          filename: string
          id: string
          kind: string
          mime_type: string
          sha256: string | null
          size_bytes: number
          storage_path: string
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          ai_extraction?: Json | null
          created_at?: string
          description?: string | null
          filename: string
          id?: string
          kind?: string
          mime_type: string
          sha256?: string | null
          size_bytes: number
          storage_path: string
          uploaded_by?: string | null
        }
        Update: {
          ai_extraction?: Json | null
          created_at?: string
          description?: string | null
          filename?: string
          id?: string
          kind?: string
          mime_type?: string
          sha256?: string | null
          size_bytes?: number
          storage_path?: string
          uploaded_by?: string | null
        }
        Relationships: []
      }
      fin_journal_entries: {
        Row: {
          category_rule_id: string | null
          created_at: string
          created_by: string | null
          description: string
          document_ids: string[]
          entry_date: string
          entry_no: number | null
          environment: string | null
          id: string
          kind: string
          needs_review: boolean
          posted_at: string | null
          posted_automatically: boolean
          posted_by: string | null
          proposal: Json | null
          reverses_entry_id: string | null
          review_reason: string | null
          rule_explanation: string | null
          source_key: string | null
          source_type: string | null
          status: string
          stripe_account_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category_rule_id?: string | null
          created_at?: string
          created_by?: string | null
          description: string
          document_ids?: string[]
          entry_date: string
          entry_no?: number | null
          environment?: string | null
          id?: string
          kind?: string
          needs_review?: boolean
          posted_at?: string | null
          posted_automatically?: boolean
          posted_by?: string | null
          proposal?: Json | null
          reverses_entry_id?: string | null
          review_reason?: string | null
          rule_explanation?: string | null
          source_key?: string | null
          source_type?: string | null
          status?: string
          stripe_account_id?: string | null
          updated_at?: string
        }
        Update: {
          category_rule_id?: string | null
          created_at?: string
          created_by?: string | null
          description?: string
          document_ids?: string[]
          entry_date?: string
          entry_no?: number | null
          environment?: string | null
          id?: string
          kind?: string
          needs_review?: boolean
          posted_at?: string | null
          posted_automatically?: boolean
          posted_by?: string | null
          proposal?: Json | null
          reverses_entry_id?: string | null
          review_reason?: string | null
          rule_explanation?: string | null
          source_key?: string | null
          source_type?: string | null
          status?: string
          stripe_account_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fin_journal_entries_reverses_entry_id_fkey"
            columns: ["reverses_entry_id"]
            isOneToOne: false
            referencedRelation: "fin_journal_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      fin_journal_lines: {
        Row: {
          account_code: string
          credit_minor: number
          debit_minor: number
          entry_id: string
          fx_rate: number | null
          fx_source: string | null
          id: string
          line_no: number
          memo: string | null
          original_amount_minor: number | null
          original_currency: string
        }
        ComputedFields: never
        Insert: {
          account_code: string
          credit_minor?: number
          debit_minor?: number
          entry_id: string
          fx_rate?: number | null
          fx_source?: string | null
          id?: string
          line_no?: number
          memo?: string | null
          original_amount_minor?: number | null
          original_currency?: string
        }
        Update: {
          account_code?: string
          credit_minor?: number
          debit_minor?: number
          entry_id?: string
          fx_rate?: number | null
          fx_source?: string | null
          id?: string
          line_no?: number
          memo?: string | null
          original_amount_minor?: number | null
          original_currency?: string
        }
        Relationships: [
          {
            foreignKeyName: "fin_journal_lines_account_code_fkey"
            columns: ["account_code"]
            isOneToOne: false
            referencedRelation: "fin_accounts"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "fin_journal_lines_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "fin_journal_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      fin_membership_rates: {
        Row: {
          amount_minor: number
          created_at: string
          created_by: string | null
          currency: string
          effective_from: string
          id: string
          note: string | null
          period_months: number
        }
        ComputedFields: never
        Insert: {
          amount_minor: number
          created_at?: string
          created_by?: string | null
          currency?: string
          effective_from: string
          id?: string
          note?: string | null
          period_months: number
        }
        Update: {
          amount_minor?: number
          created_at?: string
          created_by?: string | null
          currency?: string
          effective_from?: string
          id?: string
          note?: string | null
          period_months?: number
        }
        Relationships: []
      }
      fin_periods: {
        Row: {
          approval_stage: string
          id: string
          kind: string
          locked_at: string | null
          locked_by: string | null
          period_end: string
          period_start: string
          reopen_reason: string | null
          reopened_at: string | null
          reopened_by: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          approval_stage?: string
          id?: string
          kind: string
          locked_at?: string | null
          locked_by?: string | null
          period_end: string
          period_start: string
          reopen_reason?: string | null
          reopened_at?: string | null
          reopened_by?: string | null
          status?: string
        }
        Update: {
          approval_stage?: string
          id?: string
          kind?: string
          locked_at?: string | null
          locked_by?: string | null
          period_end?: string
          period_start?: string
          reopen_reason?: string | null
          reopened_at?: string | null
          reopened_by?: string | null
          status?: string
        }
        Relationships: []
      }
      fin_reimbursement_claims: {
        Row: {
          amount_minor: number
          claimant_id: string
          claimant_name: string
          created_at: string
          document_ids: string[]
          expense_account_code: string | null
          expense_date: string | null
          id: string
          is_opening: boolean
          journal_entry_id: string | null
          status: string
          title: string
        }
        ComputedFields: never
        Insert: {
          amount_minor: number
          claimant_id: string
          claimant_name: string
          created_at?: string
          document_ids?: string[]
          expense_account_code?: string | null
          expense_date?: string | null
          id?: string
          is_opening?: boolean
          journal_entry_id?: string | null
          status?: string
          title: string
        }
        Update: {
          amount_minor?: number
          claimant_id?: string
          claimant_name?: string
          created_at?: string
          document_ids?: string[]
          expense_account_code?: string | null
          expense_date?: string | null
          id?: string
          is_opening?: boolean
          journal_entry_id?: string | null
          status?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "fin_reimbursement_claims_expense_account_code_fkey"
            columns: ["expense_account_code"]
            isOneToOne: false
            referencedRelation: "fin_accounts"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "fin_reimbursement_claims_journal_entry_id_fkey"
            columns: ["journal_entry_id"]
            isOneToOne: false
            referencedRelation: "fin_journal_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      fin_repayments: {
        Row: {
          amount_minor: number
          bank_transaction_id: string | null
          claimant_id: string
          created_at: string
          created_by: string | null
          id: string
          journal_entry_id: string | null
          note: string | null
          paid_on: string
        }
        ComputedFields: never
        Insert: {
          amount_minor: number
          bank_transaction_id?: string | null
          claimant_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          journal_entry_id?: string | null
          note?: string | null
          paid_on: string
        }
        Update: {
          amount_minor?: number
          bank_transaction_id?: string | null
          claimant_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          journal_entry_id?: string | null
          note?: string | null
          paid_on?: string
        }
        Relationships: [
          {
            foreignKeyName: "fin_repayments_bank_transaction_id_fkey"
            columns: ["bank_transaction_id"]
            isOneToOne: false
            referencedRelation: "fin_bank_transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fin_repayments_journal_entry_id_fkey"
            columns: ["journal_entry_id"]
            isOneToOne: false
            referencedRelation: "fin_journal_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      fin_settings: {
        Row: {
          auto_posting_enabled: boolean
          auto_posting_enabled_at: string | null
          auto_posting_enabled_by: string | null
          cutoff_approved_at: string | null
          cutoff_approved_by: string | null
          cutoff_at: string | null
          external_backup_destination: string | null
          fiscal_year: string
          founded_on: string
          id: number
          org_name: string
          rules_approved_at: string | null
          rules_approved_by: string | null
          treasurer_name: string
          updated_at: string
          vat_confirmed_at: string | null
          vat_note: string | null
        }
        ComputedFields: never
        Insert: {
          auto_posting_enabled?: boolean
          auto_posting_enabled_at?: string | null
          auto_posting_enabled_by?: string | null
          cutoff_approved_at?: string | null
          cutoff_approved_by?: string | null
          cutoff_at?: string | null
          external_backup_destination?: string | null
          fiscal_year?: string
          founded_on?: string
          id?: number
          org_name?: string
          rules_approved_at?: string | null
          rules_approved_by?: string | null
          treasurer_name?: string
          updated_at?: string
          vat_confirmed_at?: string | null
          vat_note?: string | null
        }
        Update: {
          auto_posting_enabled?: boolean
          auto_posting_enabled_at?: string | null
          auto_posting_enabled_by?: string | null
          cutoff_approved_at?: string | null
          cutoff_approved_by?: string | null
          cutoff_at?: string | null
          external_backup_destination?: string | null
          fiscal_year?: string
          founded_on?: string
          id?: number
          org_name?: string
          rules_approved_at?: string | null
          rules_approved_by?: string | null
          treasurer_name?: string
          updated_at?: string
          vat_confirmed_at?: string | null
          vat_note?: string | null
        }
        Relationships: []
      }
      fin_stripe_access_checks: {
        Row: {
          checked_at: string
          environment: string
          id: string
          results: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          checked_at?: string
          environment: string
          id?: string
          results: NonNullable<Json>
        }
        Update: {
          checked_at?: string
          environment?: string
          id?: string
          results?: NonNullable<Json>
        }
        Relationships: []
      }
      fin_stripe_events: {
        Row: {
          attempts: number
          environment: string
          event_id: string
          last_error: string | null
          object_id: string | null
          processed_at: string | null
          received_at: string
          type: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          environment: string
          event_id: string
          last_error?: string | null
          object_id?: string | null
          processed_at?: string | null
          received_at?: string
          type: string
        }
        Update: {
          attempts?: number
          environment?: string
          event_id?: string
          last_error?: string | null
          object_id?: string | null
          processed_at?: string | null
          received_at?: string
          type?: string
        }
        Relationships: []
      }
      fin_stripe_objects: {
        Row: {
          amount_minor: number | null
          currency: string | null
          data: NonNullable<Json>
          environment: string
          fetched_at: string
          id: string
          is_historical: boolean
          object_type: string
          source_id: string | null
          status: string | null
          stripe_account_id: string
          stripe_created_at: string | null
          stripe_id: string
          unresolved: boolean
        }
        ComputedFields: never
        Insert: {
          amount_minor?: number | null
          currency?: string | null
          data: NonNullable<Json>
          environment: string
          fetched_at?: string
          id?: string
          is_historical?: boolean
          object_type: string
          source_id?: string | null
          status?: string | null
          stripe_account_id?: string
          stripe_created_at?: string | null
          stripe_id: string
          unresolved?: boolean
        }
        Update: {
          amount_minor?: number | null
          currency?: string | null
          data?: NonNullable<Json>
          environment?: string
          fetched_at?: string
          id?: string
          is_historical?: boolean
          object_type?: string
          source_id?: string | null
          status?: string | null
          stripe_account_id?: string
          stripe_created_at?: string | null
          stripe_id?: string
          unresolved?: boolean
        }
        Relationships: []
      }
      fin_stripe_sync_state: {
        Row: {
          completed: boolean
          cursor: string | null
          environment: string
          last_error: string | null
          last_run_at: string | null
          last_success_at: string | null
          object_type: string
        }
        ComputedFields: never
        Insert: {
          completed?: boolean
          cursor?: string | null
          environment: string
          last_error?: string | null
          last_run_at?: string | null
          last_success_at?: string | null
          object_type: string
        }
        Update: {
          completed?: boolean
          cursor?: string | null
          environment?: string
          last_error?: string | null
          last_run_at?: string | null
          last_success_at?: string | null
          object_type?: string
        }
        Relationships: []
      }
      fin_sync_errors: {
        Row: {
          context: string
          created_at: string
          environment: string | null
          id: string
          message: string
          resolved_at: string | null
        }
        ComputedFields: never
        Insert: {
          context: string
          created_at?: string
          environment?: string | null
          id?: string
          message: string
          resolved_at?: string | null
        }
        Update: {
          context?: string
          created_at?: string
          environment?: string | null
          id?: string
          message?: string
          resolved_at?: string | null
        }
        Relationships: []
      }
      fin_user_roles: {
        Row: {
          created_at: string
          granted_by: string | null
          id: string
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          granted_by?: string | null
          id?: string
          role: string
          user_id: string
        }
        Update: {
          created_at?: string
          granted_by?: string | null
          id?: string
          role?: string
          user_id?: string
        }
        Relationships: []
      }
      group_messages: {
        Row: {
          body: string
          created_at: string
          group_id: string
          id: string
          sender_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          group_id: string
          id?: string
          sender_id: string
        }
        Update: {
          body?: string
          created_at?: string
          group_id?: string
          id?: string
          sender_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_messages_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "chat_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      guest_codes: {
        Row: {
          code: string
          created_at: string
          created_by: string | null
          id: string
          label: string
          last_used_at: string | null
          revoked: boolean
          user_id: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          created_by?: string | null
          id?: string
          label: string
          last_used_at?: string | null
          revoked?: boolean
          user_id: string
        }
        Update: {
          code?: string
          created_at?: string
          created_by?: string | null
          id?: string
          label?: string
          last_used_at?: string | null
          revoked?: boolean
          user_id?: string
        }
        Relationships: []
      }
      leaderboard_times: {
        Row: {
          best_lap_ms: number
          car_class: string
          car_model: string | null
          created_at: string
          division_id: string | null
          driver_name: string
          game_version: string | null
          id: string
          layout: string | null
          recorded_at: string | null
          source: string
          track: string
          uploaded_by: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          best_lap_ms: number
          car_class: string
          car_model?: string | null
          created_at?: string
          division_id?: string | null
          driver_name: string
          game_version?: string | null
          id?: string
          layout?: string | null
          recorded_at?: string | null
          source: string
          track: string
          uploaded_by: string
          user_id: string
        }
        Update: {
          best_lap_ms?: number
          car_class?: string
          car_model?: string | null
          created_at?: string
          division_id?: string | null
          driver_name?: string
          game_version?: string | null
          id?: string
          layout?: string | null
          recorded_at?: string | null
          source?: string
          track?: string
          uploaded_by?: string
          user_id?: string
        }
        Relationships: []
      }
      league_results: {
        Row: {
          avg_lap_ms: number | null
          best_lap_ms: number | null
          car_class: string
          car_model: string | null
          created_at: string
          division_id: string | null
          dsq: boolean
          id: string
          laps: number | null
          layout: string | null
          league_id: string
          notes: string | null
          points: number | null
          points_penalty: number
          position: number | null
          position_penalty: number
          round: number | null
          session_type: string
          status: string | null
          time_penalty_ms: number
          track: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          avg_lap_ms?: number | null
          best_lap_ms?: number | null
          car_class: string
          car_model?: string | null
          created_at?: string
          division_id?: string | null
          dsq?: boolean
          id?: string
          laps?: number | null
          layout?: string | null
          league_id: string
          notes?: string | null
          points?: number | null
          points_penalty?: number
          position?: number | null
          position_penalty?: number
          round?: number | null
          session_type?: string
          status?: string | null
          time_penalty_ms?: number
          track: string
          updated_at?: string
          user_id: string
        }
        Update: {
          avg_lap_ms?: number | null
          best_lap_ms?: number | null
          car_class?: string
          car_model?: string | null
          created_at?: string
          division_id?: string | null
          dsq?: boolean
          id?: string
          laps?: number | null
          layout?: string | null
          league_id?: string
          notes?: string | null
          points?: number | null
          points_penalty?: number
          position?: number | null
          position_penalty?: number
          round?: number | null
          session_type?: string
          status?: string | null
          time_penalty_ms?: number
          track?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "league_results_division_id_fkey"
            columns: ["division_id"]
            isOneToOne: false
            referencedRelation: "divisions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "league_results_league_id_fkey"
            columns: ["league_id"]
            isOneToOne: false
            referencedRelation: "leagues"
            referencedColumns: ["id"]
          },
        ]
      }
      league_rules_acknowledgements: {
        Row: {
          acknowledged_at: string
          league_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          acknowledged_at?: string
          league_id: string
          user_id: string
        }
        Update: {
          acknowledged_at?: string
          league_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "league_rules_acknowledgements_league_id_fkey"
            columns: ["league_id"]
            isOneToOne: false
            referencedRelation: "leagues"
            referencedColumns: ["id"]
          },
        ]
      }
      league_team_entries: {
        Row: {
          car_class: string
          created_at: string
          id: string
          league_id: string
          locked_at: string | null
          status: Database["public"]["Enums"]["league_team_entry_status"]
          submitted_by: string
          team_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          car_class: string
          created_at?: string
          id?: string
          league_id: string
          locked_at?: string | null
          status?: Database["public"]["Enums"]["league_team_entry_status"]
          submitted_by: string
          team_id: string
          updated_at?: string
        }
        Update: {
          car_class?: string
          created_at?: string
          id?: string
          league_id?: string
          locked_at?: string | null
          status?: Database["public"]["Enums"]["league_team_entry_status"]
          submitted_by?: string
          team_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "league_team_entries_league_id_fkey"
            columns: ["league_id"]
            isOneToOne: false
            referencedRelation: "leagues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "league_team_entries_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      league_team_lineup: {
        Row: {
          created_at: string
          discord_channel_id: string | null
          discord_message_id: string | null
          effective_from: string | null
          effective_until: string | null
          id: string
          league_id: string
          league_team_entry_id: string
          responded_at: string | null
          status: Database["public"]["Enums"]["league_team_lineup_status"]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          discord_channel_id?: string | null
          discord_message_id?: string | null
          effective_from?: string | null
          effective_until?: string | null
          id?: string
          league_id: string
          league_team_entry_id: string
          responded_at?: string | null
          status?: Database["public"]["Enums"]["league_team_lineup_status"]
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          discord_channel_id?: string | null
          discord_message_id?: string | null
          effective_from?: string | null
          effective_until?: string | null
          id?: string
          league_id?: string
          league_team_entry_id?: string
          responded_at?: string | null
          status?: Database["public"]["Enums"]["league_team_lineup_status"]
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "league_team_lineup_league_id_fkey"
            columns: ["league_id"]
            isOneToOne: false
            referencedRelation: "leagues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "league_team_lineup_league_team_entry_id_fkey"
            columns: ["league_team_entry_id"]
            isOneToOne: false
            referencedRelation: "league_team_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      leagues: {
        Row: {
          approved_only: boolean
          banner_url: string | null
          briefing_required: boolean
          car_class: string | null
          car_lock_at: string | null
          car_lock_never: boolean
          card_image_url: string | null
          category_lock_at: string | null
          class_configs: NonNullable<Json>
          created_at: string
          created_by: string | null
          description: string | null
          discord_role_id: string | null
          discord_signup_open_notified_at: string | null
          driver_category: string | null
          event_settings: NonNullable<Json>
          id: string
          incident_channel_id: string | null
          is_offseason: boolean
          membership_required: boolean
          name: string
          points_system: NonNullable<Json>
          protest_open_delay_hours: number
          protest_tickets_per_season: number
          protest_window_hours: number
          published: boolean
          separate_division_standings: boolean
          server_setup: Json | null
          signup_open_notified_at: string | null
          signup_opens_at: string | null
          sort_order: number
          standings_channel_id: string | null
          teams_allowed: boolean
        }
        ComputedFields: never
        Insert: {
          approved_only?: boolean
          banner_url?: string | null
          briefing_required?: boolean
          car_class?: string | null
          car_lock_at?: string | null
          car_lock_never?: boolean
          card_image_url?: string | null
          category_lock_at?: string | null
          class_configs?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          description?: string | null
          discord_role_id?: string | null
          discord_signup_open_notified_at?: string | null
          driver_category?: string | null
          event_settings?: NonNullable<Json>
          id?: string
          incident_channel_id?: string | null
          is_offseason?: boolean
          membership_required?: boolean
          name: string
          points_system?: NonNullable<Json>
          protest_open_delay_hours?: number
          protest_tickets_per_season?: number
          protest_window_hours?: number
          published?: boolean
          separate_division_standings?: boolean
          server_setup?: Json | null
          signup_open_notified_at?: string | null
          signup_opens_at?: string | null
          sort_order?: number
          standings_channel_id?: string | null
          teams_allowed?: boolean
        }
        Update: {
          approved_only?: boolean
          banner_url?: string | null
          briefing_required?: boolean
          car_class?: string | null
          car_lock_at?: string | null
          car_lock_never?: boolean
          card_image_url?: string | null
          category_lock_at?: string | null
          class_configs?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          description?: string | null
          discord_role_id?: string | null
          discord_signup_open_notified_at?: string | null
          driver_category?: string | null
          event_settings?: NonNullable<Json>
          id?: string
          incident_channel_id?: string | null
          is_offseason?: boolean
          membership_required?: boolean
          name?: string
          points_system?: NonNullable<Json>
          protest_open_delay_hours?: number
          protest_tickets_per_season?: number
          protest_window_hours?: number
          published?: boolean
          separate_division_standings?: boolean
          server_setup?: Json | null
          signup_open_notified_at?: string | null
          signup_opens_at?: string | null
          sort_order?: number
          standings_channel_id?: string | null
          teams_allowed?: boolean
        }
        Relationships: []
      }
      membership_checkout_settings: {
        Row: {
          enabled: boolean
          environment: string
          stripe_account_id: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          environment: string
          stripe_account_id?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          enabled?: boolean
          environment?: string
          stripe_account_id?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      membership_orders: {
        Row: {
          amount_minor: number
          contact_email: string | null
          created_at: string
          currency: string
          environment: string
          expires_at: string
          id: string
          league_id: string
          paid_at: string | null
          period_months: number
          rate_id: string
          refunded_minor: number
          status: string
          stripe_account_id: string
          stripe_payment_intent_id: string | null
          stripe_session_id: string | null
          user_id: string
          valid_from: string | null
          valid_until: string | null
          welcome_email_sent_at: string | null
        }
        ComputedFields: never
        Insert: {
          amount_minor: number
          contact_email?: string | null
          created_at?: string
          currency?: string
          environment: string
          expires_at?: string
          id?: string
          league_id: string
          paid_at?: string | null
          period_months: number
          rate_id: string
          refunded_minor?: number
          status?: string
          stripe_account_id: string
          stripe_payment_intent_id?: string | null
          stripe_session_id?: string | null
          user_id: string
          valid_from?: string | null
          valid_until?: string | null
          welcome_email_sent_at?: string | null
        }
        Update: {
          amount_minor?: number
          contact_email?: string | null
          created_at?: string
          currency?: string
          environment?: string
          expires_at?: string
          id?: string
          league_id?: string
          paid_at?: string | null
          period_months?: number
          rate_id?: string
          refunded_minor?: number
          status?: string
          stripe_account_id?: string
          stripe_payment_intent_id?: string | null
          stripe_session_id?: string | null
          user_id?: string
          valid_from?: string | null
          valid_until?: string | null
          welcome_email_sent_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "membership_orders_league_id_fkey"
            columns: ["league_id"]
            isOneToOne: false
            referencedRelation: "leagues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "membership_orders_rate_id_fkey"
            columns: ["rate_id"]
            isOneToOne: false
            referencedRelation: "fin_membership_rates"
            referencedColumns: ["id"]
          },
        ]
      }
      message_templates: {
        Row: {
          body: string
          created_at: string
          default_channel_id: string | null
          id: string
          is_system: boolean
          key: string
          kind: string
          league_id: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          default_channel_id?: string | null
          id?: string
          is_system?: boolean
          key: string
          kind?: string
          league_id?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          body?: string
          created_at?: string
          default_channel_id?: string | null
          id?: string
          is_system?: boolean
          key?: string
          kind?: string
          league_id?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "message_templates_league_id_fkey"
            columns: ["league_id"]
            isOneToOne: false
            referencedRelation: "leagues"
            referencedColumns: ["id"]
          },
        ]
      }
      news_posts: {
        Row: {
          body: string | null
          created_at: string
          created_by: string | null
          expires_at: string
          id: string
          image_path: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          created_at?: string
          created_by?: string | null
          expires_at: string
          id?: string
          image_path?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          body?: string | null
          created_at?: string
          created_by?: string | null
          expires_at?: string
          id?: string
          image_path?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      notifications: {
        Row: {
          body: string | null
          created_at: string
          id: string
          link: string | null
          read_at: string | null
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          created_at?: string
          id?: string
          link?: string | null
          read_at?: string | null
          title: string
          user_id: string
        }
        Update: {
          body?: string | null
          created_at?: string
          id?: string
          link?: string | null
          read_at?: string | null
          title?: string
          user_id?: string
        }
        Relationships: []
      }
      overtaking_clips: {
        Row: {
          created_at: string
          id: string
          title: string | null
          updated_at: string
          user_id: string
          week_start: string
          youtube_id: string
          youtube_url: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          title?: string | null
          updated_at?: string
          user_id: string
          week_start?: string
          youtube_id: string
          youtube_url: string
        }
        Update: {
          created_at?: string
          id?: string
          title?: string | null
          updated_at?: string
          user_id?: string
          week_start?: string
          youtube_id?: string
          youtube_url?: string
        }
        Relationships: []
      }
      overtaking_discord_posts: {
        Row: {
          clip_id: string
          posted_at: string
          week_start: string
        }
        ComputedFields: never
        Insert: {
          clip_id: string
          posted_at?: string
          week_start: string
        }
        Update: {
          clip_id?: string
          posted_at?: string
          week_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "overtaking_discord_posts_clip_id_fkey"
            columns: ["clip_id"]
            isOneToOne: false
            referencedRelation: "overtaking_clips"
            referencedColumns: ["id"]
          },
        ]
      }
      overtaking_votes: {
        Row: {
          clip_id: string
          created_at: string
          id: string
          user_id: string
          week_start: string
        }
        ComputedFields: never
        Insert: {
          clip_id: string
          created_at?: string
          id?: string
          user_id: string
          week_start: string
        }
        Update: {
          clip_id?: string
          created_at?: string
          id?: string
          user_id?: string
          week_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "overtaking_votes_clip_id_fkey"
            columns: ["clip_id"]
            isOneToOne: false
            referencedRelation: "overtaking_clips"
            referencedColumns: ["id"]
          },
        ]
      }
      partner_benefits: {
        Row: {
          active: boolean
          body: string | null
          created_at: string
          created_by: string | null
          hero_image_path: string | null
          id: string
          logo_path: string | null
          name: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          body?: string | null
          created_at?: string
          created_by?: string | null
          hero_image_path?: string | null
          id?: string
          logo_path?: string | null
          name: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          active?: boolean
          body?: string | null
          created_at?: string
          created_by?: string | null
          hero_image_path?: string | null
          id?: string
          logo_path?: string | null
          name?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      points_system_templates: {
        Row: {
          created_at: string
          created_by: string | null
          description: string | null
          fastest_lap_points: number
          id: string
          name: string
          points_per_position: number[]
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          fastest_lap_points?: number
          id?: string
          name: string
          points_per_position?: number[]
        }
        Update: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          fastest_lap_points?: number
          id?: string
          name?: string
          points_per_position?: number[]
        }
        Relationships: []
      }
      profiles: {
        Row: {
          accepts_danish: boolean
          achievements: string | null
          approved: boolean
          avatar_url: string | null
          bio: string | null
          created_at: string
          discord_avatar_url: string | null
          display_name: string | null
          donation_note: string | null
          donation_tier: Database["public"]["Enums"]["donation_tier"] | null
          donation_total_dkk: number
          id: string
          lmu_name: string | null
          media_consent: boolean
          stream_photo_path: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          accepts_danish?: boolean
          achievements?: string | null
          approved?: boolean
          avatar_url?: string | null
          bio?: string | null
          created_at?: string
          discord_avatar_url?: string | null
          display_name?: string | null
          donation_note?: string | null
          donation_tier?: Database["public"]["Enums"]["donation_tier"] | null
          donation_total_dkk?: number
          id: string
          lmu_name?: string | null
          media_consent?: boolean
          stream_photo_path?: string | null
          updated_at?: string
        }
        Update: {
          accepts_danish?: boolean
          achievements?: string | null
          approved?: boolean
          avatar_url?: string | null
          bio?: string | null
          created_at?: string
          discord_avatar_url?: string | null
          display_name?: string | null
          donation_note?: string | null
          donation_tier?: Database["public"]["Enums"]["donation_tier"] | null
          donation_total_dkk?: number
          id?: string
          lmu_name?: string | null
          media_consent?: boolean
          stream_photo_path?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      profiles_private: {
        Row: {
          address: string | null
          address_consent_at: string | null
          age: number | null
          city: string | null
          country: string | null
          created_at: string
          discord_linked_at: string | null
          discord_server_nickname: string | null
          discord_user_id: string | null
          discord_username: string | null
          pending_discord_message_id: string | null
          postal_code: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          address_consent_at?: string | null
          age?: number | null
          city?: string | null
          country?: string | null
          created_at?: string
          discord_linked_at?: string | null
          discord_server_nickname?: string | null
          discord_user_id?: string | null
          discord_username?: string | null
          pending_discord_message_id?: string | null
          postal_code?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          address?: string | null
          address_consent_at?: string | null
          age?: number | null
          city?: string | null
          country?: string | null
          created_at?: string
          discord_linked_at?: string | null
          discord_server_nickname?: string | null
          discord_user_id?: string | null
          discord_username?: string | null
          pending_discord_message_id?: string | null
          postal_code?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      protest_involved: {
        Row: {
          created_at: string
          driver_name: string
          id: string
          protest_id: string
          responded_at: string | null
          response: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          driver_name: string
          id?: string
          protest_id: string
          responded_at?: string | null
          response?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          driver_name?: string
          id?: string
          protest_id?: string
          responded_at?: string | null
          response?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "protest_involved_protest_id_fkey"
            columns: ["protest_id"]
            isOneToOne: false
            referencedRelation: "protests"
            referencedColumns: ["id"]
          },
        ]
      }
      protests: {
        Row: {
          corner: string | null
          created_at: string
          description: string
          division_id: string
          id: string
          involved_drivers: string | null
          lap_number: number | null
          race_start_at: string | null
          ruled_at: string | null
          ruled_by: string | null
          server_key: string | null
          server_name_snapshot: string | null
          status: Database["public"]["Enums"]["protest_status"]
          submitted_by: string
          verdict_details: NonNullable<Json>
          verdict_outcome: Database["public"]["Enums"]["verdict_outcome"] | null
          verdict_reason: string | null
          video_url: string | null
          window_closes_at: string | null
          window_opens_at: string | null
        }
        ComputedFields: never
        Insert: {
          corner?: string | null
          created_at?: string
          description: string
          division_id: string
          id?: string
          involved_drivers?: string | null
          lap_number?: number | null
          race_start_at?: string | null
          ruled_at?: string | null
          ruled_by?: string | null
          server_key?: string | null
          server_name_snapshot?: string | null
          status?: Database["public"]["Enums"]["protest_status"]
          submitted_by: string
          verdict_details?: NonNullable<Json>
          verdict_outcome?:
            | Database["public"]["Enums"]["verdict_outcome"]
            | null
          verdict_reason?: string | null
          video_url?: string | null
          window_closes_at?: string | null
          window_opens_at?: string | null
        }
        Update: {
          corner?: string | null
          created_at?: string
          description?: string
          division_id?: string
          id?: string
          involved_drivers?: string | null
          lap_number?: number | null
          race_start_at?: string | null
          ruled_at?: string | null
          ruled_by?: string | null
          server_key?: string | null
          server_name_snapshot?: string | null
          status?: Database["public"]["Enums"]["protest_status"]
          submitted_by?: string
          verdict_details?: NonNullable<Json>
          verdict_outcome?:
            | Database["public"]["Enums"]["verdict_outcome"]
            | null
          verdict_reason?: string | null
          video_url?: string | null
          window_closes_at?: string | null
          window_opens_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "protests_division_id_fkey"
            columns: ["division_id"]
            isOneToOne: false
            referencedRelation: "divisions"
            referencedColumns: ["id"]
          },
        ]
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          id: string
          last_used_at: string | null
          p256dh: string
          user_agent: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          id?: string
          last_used_at?: string | null
          p256dh: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          id?: string
          last_used_at?: string | null
          p256dh?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      ruleset_sections: {
        Row: {
          created_at: string
          id: string
          league_id: string
          section_number: string
          sort_order: number
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          league_id: string
          section_number: string
          sort_order?: number
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          league_id?: string
          section_number?: string
          sort_order?: number
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ruleset_sections_league_id_fkey"
            columns: ["league_id"]
            isOneToOne: false
            referencedRelation: "leagues"
            referencedColumns: ["id"]
          },
        ]
      }
      ruleset_template_rules: {
        Row: {
          content: string
          created_at: string
          id: string
          section_number: string | null
          sort_order: number
          template_id: string
          title: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          id?: string
          section_number?: string | null
          sort_order?: number
          template_id: string
          title: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          section_number?: string | null
          sort_order?: number
          template_id?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "ruleset_template_rules_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "ruleset_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      ruleset_template_sections: {
        Row: {
          created_at: string
          id: string
          section_number: string
          sort_order: number
          template_id: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          section_number: string
          sort_order?: number
          template_id: string
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          section_number?: string
          sort_order?: number
          template_id?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ruleset_template_sections_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "ruleset_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      ruleset_templates: {
        Row: {
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          name: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          name?: string
        }
        Relationships: []
      }
      rulesets: {
        Row: {
          content: string
          created_at: string
          id: string
          league_id: string
          section_number: string | null
          sort_order: number
          title: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          id?: string
          league_id: string
          section_number?: string | null
          sort_order?: number
          title: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          league_id?: string
          section_number?: string | null
          sort_order?: number
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "rulesets_league_id_fkey"
            columns: ["league_id"]
            isOneToOne: false
            referencedRelation: "leagues"
            referencedColumns: ["id"]
          },
        ]
      }
      sponsor_settings: {
        Row: {
          enabled: boolean
          id: number
          position: string
          rotate_seconds: number
          show_name: boolean
          show_on_mobile: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          id?: number
          position?: string
          rotate_seconds?: number
          show_name?: boolean
          show_on_mobile?: boolean
          updated_at?: string
        }
        Update: {
          enabled?: boolean
          id?: number
          position?: string
          rotate_seconds?: number
          show_name?: boolean
          show_on_mobile?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      sponsors: {
        Row: {
          active: boolean
          created_at: string
          created_by: string | null
          description: string | null
          ends_at: string | null
          id: string
          logo_path: string | null
          name: string
          sort_order: number
          starts_at: string | null
          updated_at: string
          website_url: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          description?: string | null
          ends_at?: string | null
          id?: string
          logo_path?: string | null
          name: string
          sort_order?: number
          starts_at?: string | null
          updated_at?: string
          website_url?: string | null
        }
        Update: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          description?: string | null
          ends_at?: string | null
          id?: string
          logo_path?: string | null
          name?: string
          sort_order?: number
          starts_at?: string | null
          updated_at?: string
          website_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sponsors_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      streaming_profile_answers: {
        Row: {
          answer: string
          created_at: string
          id: string
          question_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          answer?: string
          created_at?: string
          id?: string
          question_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          answer?: string
          created_at?: string
          id?: string
          question_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "streaming_profile_answers_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "streaming_profile_questions"
            referencedColumns: ["id"]
          },
        ]
      }
      streaming_profile_questions: {
        Row: {
          active: boolean
          created_at: string
          help_text: string | null
          id: string
          position: number
          question_text: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          help_text?: string | null
          id?: string
          position?: number
          question_text: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          help_text?: string | null
          id?: string
          position?: number
          question_text?: string
          updated_at?: string
        }
        Relationships: []
      }
      suppressed_emails: {
        Row: {
          created_at: string
          email: string
          id: string
          metadata: Json | null
          reason: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          metadata?: Json | null
          reason: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          metadata?: Json | null
          reason?: string
        }
        Relationships: []
      }
      survey_answers: {
        Row: {
          choice_values: string[]
          created_at: string
          id: string
          question_id: string
          response_id: string
          text_value: string | null
        }
        ComputedFields: never
        Insert: {
          choice_values?: string[]
          created_at?: string
          id?: string
          question_id: string
          response_id: string
          text_value?: string | null
        }
        Update: {
          choice_values?: string[]
          created_at?: string
          id?: string
          question_id?: string
          response_id?: string
          text_value?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "survey_answers_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "survey_questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "survey_answers_response_id_fkey"
            columns: ["response_id"]
            isOneToOne: false
            referencedRelation: "survey_responses"
            referencedColumns: ["id"]
          },
        ]
      }
      survey_questions: {
        Row: {
          created_at: string
          id: string
          options: NonNullable<Json>
          position: number
          question_text: string
          question_type: string
          required: boolean
          survey_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          options?: NonNullable<Json>
          position?: number
          question_text: string
          question_type: string
          required?: boolean
          survey_id: string
        }
        Update: {
          created_at?: string
          id?: string
          options?: NonNullable<Json>
          position?: number
          question_text?: string
          question_type?: string
          required?: boolean
          survey_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "survey_questions_survey_id_fkey"
            columns: ["survey_id"]
            isOneToOne: false
            referencedRelation: "surveys"
            referencedColumns: ["id"]
          },
        ]
      }
      survey_responses: {
        Row: {
          created_at: string
          id: string
          survey_id: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          survey_id: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          survey_id?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "survey_responses_survey_id_fkey"
            columns: ["survey_id"]
            isOneToOne: false
            referencedRelation: "surveys"
            referencedColumns: ["id"]
          },
        ]
      }
      surveys: {
        Row: {
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          is_active: boolean
          is_anonymous: boolean
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          is_active?: boolean
          is_anonymous?: boolean
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          is_active?: boolean
          is_anonymous?: boolean
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      team_applications: {
        Row: {
          car_class: string | null
          created_at: string
          id: string
          message: string | null
          responded_at: string | null
          status: Database["public"]["Enums"]["team_request_status"]
          team_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          car_class?: string | null
          created_at?: string
          id?: string
          message?: string | null
          responded_at?: string | null
          status?: Database["public"]["Enums"]["team_request_status"]
          team_id: string
          user_id: string
        }
        Update: {
          car_class?: string | null
          created_at?: string
          id?: string
          message?: string | null
          responded_at?: string | null
          status?: Database["public"]["Enums"]["team_request_status"]
          team_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "team_applications_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      team_invitations: {
        Row: {
          car_class: string | null
          created_at: string
          discord_channel_id: string | null
          discord_message_id: string | null
          id: string
          invited_by: string
          responded_at: string | null
          status: Database["public"]["Enums"]["team_request_status"]
          team_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          car_class?: string | null
          created_at?: string
          discord_channel_id?: string | null
          discord_message_id?: string | null
          id?: string
          invited_by: string
          responded_at?: string | null
          status?: Database["public"]["Enums"]["team_request_status"]
          team_id: string
          user_id: string
        }
        Update: {
          car_class?: string | null
          created_at?: string
          discord_channel_id?: string | null
          discord_message_id?: string | null
          id?: string
          invited_by?: string
          responded_at?: string | null
          status?: Database["public"]["Enums"]["team_request_status"]
          team_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "team_invitations_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      team_members: {
        Row: {
          car_class: string | null
          created_at: string
          id: string
          role: Database["public"]["Enums"]["team_member_role"]
          team_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          car_class?: string | null
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["team_member_role"]
          team_id: string
          user_id: string
        }
        Update: {
          car_class?: string | null
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["team_member_role"]
          team_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "team_members_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      team_ratings: {
        Row: {
          components: NonNullable<Json>
          confidence: number
          percentile: number | null
          score: number
          team_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          components?: NonNullable<Json>
          confidence?: number
          percentile?: number | null
          score?: number
          team_id: string
          updated_at?: string
        }
        Update: {
          components?: NonNullable<Json>
          confidence?: number
          percentile?: number | null
          score?: number
          team_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "team_ratings_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: true
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      teams: {
        Row: {
          bio: string | null
          created_at: string
          discord_category_id: string | null
          discord_role_id: string | null
          discord_synced_at: string | null
          discord_text_channel_id: string | null
          discord_voice_channel_id: string | null
          discord_welcome_sent_at: string | null
          id: string
          logo_url: string | null
          name: string
          owner_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bio?: string | null
          created_at?: string
          discord_category_id?: string | null
          discord_role_id?: string | null
          discord_synced_at?: string | null
          discord_text_channel_id?: string | null
          discord_voice_channel_id?: string | null
          discord_welcome_sent_at?: string | null
          id?: string
          logo_url?: string | null
          name: string
          owner_id: string
          updated_at?: string
        }
        Update: {
          bio?: string | null
          created_at?: string
          discord_category_id?: string | null
          discord_role_id?: string | null
          discord_synced_at?: string | null
          discord_text_channel_id?: string | null
          discord_voice_channel_id?: string | null
          discord_welcome_sent_at?: string | null
          id?: string
          logo_url?: string | null
          name?: string
          owner_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      user_class_rating_history: {
        Row: {
          car_class: string
          components: Json | null
          confidence: number | null
          id: string
          percentile: number | null
          recorded_at: string
          score: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          car_class: string
          components?: Json | null
          confidence?: number | null
          id?: string
          percentile?: number | null
          recorded_at?: string
          score: number
          user_id: string
        }
        Update: {
          car_class?: string
          components?: Json | null
          confidence?: number | null
          id?: string
          percentile?: number | null
          recorded_at?: string
          score?: number
          user_id?: string
        }
        Relationships: []
      }
      user_class_ratings: {
        Row: {
          car_class: string
          components: Json | null
          confidence: number
          created_at: string
          id: string
          percentile: number | null
          score: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          car_class: string
          components?: Json | null
          confidence?: number
          created_at?: string
          id?: string
          percentile?: number | null
          score?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          car_class?: string
          components?: Json | null
          confidence?: number
          created_at?: string
          id?: string
          percentile?: number | null
          score?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_league_ratings: {
        Row: {
          car_class: string
          components: NonNullable<Json>
          confidence: number
          league_id: string
          score: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          car_class: string
          components?: NonNullable<Json>
          confidence?: number
          league_id: string
          score?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          car_class?: string
          components?: NonNullable<Json>
          confidence?: number
          league_id?: string
          score?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_league_ratings_league_id_fkey"
            columns: ["league_id"]
            isOneToOne: false
            referencedRelation: "leagues"
            referencedColumns: ["id"]
          },
        ]
      }
      user_rating_history: {
        Row: {
          car_class: string | null
          delta: number | null
          id: string
          league_id: string | null
          recorded_at: string
          round: number | null
          score: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          car_class?: string | null
          delta?: number | null
          id?: string
          league_id?: string | null
          recorded_at?: string
          round?: number | null
          score: number
          user_id: string
        }
        Update: {
          car_class?: string | null
          delta?: number | null
          id?: string
          league_id?: string | null
          recorded_at?: string
          round?: number | null
          score?: number
          user_id?: string
        }
        Relationships: []
      }
      user_ratings: {
        Row: {
          percentile: number | null
          races_count: number
          score: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          percentile?: number | null
          races_count?: number
          score?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          percentile?: number | null
          races_count?: number
          score?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      division_absences_public: {
        Row: {
          created_at: string | null
          division_id: string | null
          id: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          division_id?: string | null
          id?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string | null
          division_id?: string | null
          id?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      account_owned_storage_objects: {
        Args: { _user_id: string }
        Returns: {
          bucket_id: string
          name: string
        }[]
      }
      admin_find_user_id_by_email: { Args: { _email: string }; Returns: string }
      admin_list_cron_jobs: {
        Args: Record<PropertyKey, never>
        Returns: {
          active: boolean
          command: string
          jobid: number
          jobname: string
          schedule: string
        }[]
      }
      admin_list_cron_runs: {
        Args: { _limit?: number }
        Returns: {
          end_time: string
          jobid: number
          jobname: string
          return_message: string
          start_time: string
          status: string
        }[]
      }
      admin_set_division_track_plan: {
        Args: {
          _closes_at: string
          _division_id: string
          _layout: string
          _mode: string
          _opens_at: string
          _options: Json
          _reveal_at: string
          _track: string
        }
        Returns: undefined
      }
      allowed_categories_for_signup: {
        Args: { _car_class: string; _league_id: string; _user_id: string }
        Returns: Json
      }
      briefing_access: {
        Args: { _division: string; _server: string }
        Returns: Json
      }
      cast_division_poll_vote: {
        Args: { _division_id: string; _option_index: number }
        Returns: undefined
      }
      change_my_entry_class: {
        Args: {
          _accept_waitlist: boolean
          _car_class: string
          _car_model: string
          _driver_category: string
          _league: string
          _team: string
        }
        Returns: Json
      }
      cleanup_inactive_addresses: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      compute_team_score: { Args: { _team_id: string }; Returns: Json }
      compute_user_class_score: {
        Args: { _car_class: string; _user_id: string }
        Returns: Json
      }
      compute_user_league_score: {
        Args: { _car_class: string; _league_id: string; _user_id: string }
        Returns: Json
      }
      confirm_server_results: {
        Args: { _confirmed: boolean; _division: string; _server: string }
        Returns: undefined
      }
      delete_email: {
        Args: { message_id: number; queue_name: string }
        Returns: boolean
      }
      division_member_servers: {
        Args: { _division: string; _user: string }
        Returns: {
          server_key: string
        }[]
      }
      division_poll_results: {
        Args: { _division_id: string }
        Returns: {
          option_index: number
          votes: number
        }[]
      }
      driver_personal_bests: {
        Args: { _driver_name?: string; _patch?: string; _user_id?: string }
        Returns: {
          best_lap_ms: number
          car_class: string
          car_model: string
          layout: string
          recorded_at: string
          track: string
        }[]
      }
      email_queue_dispatch: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      enqueue_email: {
        Args: { payload: Json; queue_name: string }
        Returns: number
      }
      fin_approve_rules: {
        Args: { _approver_name: string; _note: string }
        Returns: Json
      }
      fin_my_roles: { Args: Record<PropertyKey, never>; Returns: string[] }
      fin_post_entry: { Args: { _entry_id: string }; Returns: undefined }
      fin_record_stripe_posting: {
        Args: {
          _account: string
          _bt_id: string
          _date: string
          _decision: string
          _description: string
          _env: string
          _explanation: string
          _lines: Json
          _reason: string
          _rule_id: string
        }
        Returns: Json
      }
      fin_record_stripe_receipt: {
        Args: {
          _account: string
          _bt_created: string
          _bt_id: string
          _date: string
          _description: string
          _document_id: string
          _env: string
          _evidence: Json
          _explanation: string
          _lines: Json
          _rule_id: string
        }
        Returns: Json
      }
      fin_reverse_entry: {
        Args: { _entry_id: string; _reason: string }
        Returns: string
      }
      get_cron_token: { Args: Record<PropertyKey, never>; Returns: string }
      get_division_lobby: {
        Args: { _division_id: string }
        Returns: {
          am_lobby_code: string
          am_lobby_password: string
          am_server_name: string
          lobby_code: string
          lobby_password: string
          server_name: string
        }[]
      }
      get_division_practice_credentials: {
        Args: { _division_id: string }
        Returns: {
          id: string
          lobby_code: string
          lobby_password: string
        }[]
      }
      get_practice_session_credentials: {
        Args: { _session_id: string }
        Returns: {
          id: string
          lobby_code: string
          lobby_password: string
        }[]
      }
      get_profile_private: {
        Args: { _user_id: string }
        Returns: {
          age: number
          discord_username: string
        }[]
      }
      is_chat_group_member: {
        Args: { _group_id: string; _user_id: string }
        Returns: boolean
      }
      is_steward: { Args: { _user_id: string }; Returns: boolean }
      league_class_rebalance_plan: {
        Args: { _car_class: string; _league_id: string }
        Returns: {
          entry_id: string
          new_category: string
          new_number: number
        }[]
      }
      league_is_active: { Args: { _league_id: string }; Returns: boolean }
      league_server_key: {
        Args: { _category: string; _class: string; _setup: Json }
        Returns: string
      }
      lmu_game_version_at: { Args: { _at: string }; Returns: string }
      lmu_game_version_sort_key: {
        Args: { _version: string }
        Returns: number[]
      }
      lmu_name_similarity: { Args: { _a: string; _b: string }; Returns: number }
      log_audit: {
        Args: {
          _action: string
          _metadata?: Json
          _new?: Json
          _old?: Json
          _row_id?: string
          _table: string
        }
        Returns: undefined
      }
      membership_active_internal: { Args: { _user: string }; Returns: boolean }
      membership_check_enrollment: {
        Args: { _league: string; _user: string }
        Returns: undefined
      }
      membership_create_order: {
        Args: { _account: string; _env: string; _league: string; _user: string }
        Returns: string
      }
      membership_settle: {
        Args: {
          _account: string
          _amount: number
          _currency: string
          _env: string
          _order: string
          _pi: string
          _session: string
          _user: string
        }
        Returns: Json
      }
      move_to_dlq: {
        Args: {
          dlq_name: string
          message_id: number
          payload: Json
          source_queue: string
        }
        Returns: number
      }
      my_media_consent: { Args: Record<PropertyKey, never>; Returns: boolean }
      my_membership_active: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      normalize_track_layout: {
        Args: { _layout: string; _track: string }
        Returns: {
          layout: string
          track: string
        }[]
      }
      overtaking_current_week_start: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      overtaking_vote_counts: {
        Args: { _clip_ids: string[] }
        Returns: {
          clip_id: string
          votes: number
        }[]
      }
      patch_division_settings: {
        Args: { _division: string; _patch: Json }
        Returns: Json
      }
      persist_server_results: {
        Args: {
          _division: string
          _quali: Json
          _race: Json
          _round?: number
          _server: string
        }
        Returns: Json
      }
      protest_context: { Args: { _division: string }; Returns: Json }
      protest_nameable_drivers: {
        Args: { _division: string; _honor_absence: boolean; _server: string }
        Returns: {
          car_class: string
          driver_category: string
          driver_name: string
          user_id: string
        }[]
      }
      protest_participants: {
        Args: { _division: string; _server: string }
        Returns: {
          car_class: string
          driver_category: string
          driver_name: string
          user_id: string
        }[]
      }
      raise_briefing_hand: {
        Args: { _division: string; _server: string }
        Returns: undefined
      }
      read_email_batch: {
        Args: { batch_size: number; queue_name: string; vt: number }
        Returns: {
          message: Json
          msg_id: number
          read_ct: number
        }[]
      }
      rebalance_league_class: {
        Args: { _car_class: string; _league_id: string }
        Returns: undefined
      }
      recalculate_league_results: { Args: { _league: string }; Returns: number }
      recompute_all_elo: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      recompute_all_team_ratings: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      recompute_donation_tier: {
        Args: { _user_id: string }
        Returns: undefined
      }
      refresh_all_user_class_ratings: {
        Args: { _car_class: string }
        Returns: undefined
      }
      refresh_class_percentiles: {
        Args: { _car_class: string }
        Returns: undefined
      }
      refresh_team_percentiles: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      refresh_team_rating: { Args: { _team_id: string }; Returns: undefined }
      refresh_user_class_rating: {
        Args: { _car_class: string; _user_id: string }
        Returns: undefined
      }
      refresh_user_league_rating: {
        Args: { _car_class: string; _league_id: string; _user_id: string }
        Returns: undefined
      }
      refresh_user_rating_percentiles: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      replace_joiner_results: {
        Args: { _division: string; _rows: Json; _user?: string }
        Returns: undefined
      }
      resolve_division_tracks: {
        Args: { _league_id: string }
        Returns: undefined
      }
      result_server_key: { Args: { _row: Json; _setup: Json }; Returns: string }
      rule_server_protest: {
        Args: {
          _outcome: string
          _points?: number
          _protest: string
          _reason: string
          _seconds?: number
          _targets: string[]
        }
        Returns: undefined
      }
      save_result_import: {
        Args: { _division: string; _import: Json; _key: string }
        Returns: Json
      }
      save_server_results: {
        Args: {
          _division: string
          _quali: Json
          _race: Json
          _round?: number
          _server: string
        }
        Returns: Json
      }
      submit_server_protest: {
        Args: {
          _corner?: string
          _description: string
          _division: string
          _involved: string[]
          _lap?: number
          _server: string
          _video?: string
        }
        Returns: string
      }
      upload_leaderboard_time_with_device_token: {
        Args: {
          _best_lap_ms: number
          _car_class: string
          _car_model: string
          _driver_name: string
          _game_version?: string
          _layout: string
          _recorded_at: string
          _token: string
          _track: string
        }
        Returns: Json
      }
      user_locked_team: { Args: { _user_id: string }; Returns: string }
      verify_cron_token: { Args: { _token: string }; Returns: boolean }
    }
    Enums: {
      app_role: "admin" | "racer" | "guest" | "coach" | "steward"
      coaching_booking_status:
        | "pending"
        | "confirmed"
        | "rejected"
        | "cancelled"
        | "completed"
      donation_tier: "bronze" | "silver" | "gold"
      league_team_entry_status: "pending" | "confirmed" | "withdrawn"
      league_team_lineup_status: "invited" | "accepted" | "declined"
      protest_status: "open" | "ruled"
      reserve_offer_status:
        | "pending"
        | "accepted"
        | "declined"
        | "expired"
        | "superseded"
      team_member_role: "owner" | "member"
      team_request_status: "pending" | "accepted" | "rejected"
      verdict_outcome:
        | "no_penalty"
        | "warning"
        | "time_penalty"
        | "position_penalty"
        | "disqualified"
        | "point_penalty"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "racer", "guest", "coach", "steward"],
      coaching_booking_status: [
        "pending",
        "confirmed",
        "rejected",
        "cancelled",
        "completed",
      ],
      donation_tier: ["bronze", "silver", "gold"],
      league_team_entry_status: ["pending", "confirmed", "withdrawn"],
      league_team_lineup_status: ["invited", "accepted", "declined"],
      protest_status: ["open", "ruled"],
      reserve_offer_status: [
        "pending",
        "accepted",
        "declined",
        "expired",
        "superseded",
      ],
      team_member_role: ["owner", "member"],
      team_request_status: ["pending", "accepted", "rejected"],
      verdict_outcome: [
        "no_penalty",
        "warning",
        "time_penalty",
        "position_penalty",
        "disqualified",
        "point_penalty",
      ],
    },
  },
} as const
