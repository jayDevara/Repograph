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
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      explanation_cache: {
        Row: { organization_id: string; analysis_id: string; model: string; cache_key: string;
          target_kind: string; target_path: string; content_hash: string; content: string; role: string | null; created_at: string }
        Insert: { organization_id: string; analysis_id: string; model: string; cache_key: string;
          target_kind: string; target_path: string; content_hash: string; content: string; role?: string | null; created_at?: string }
        Update: { content?: string; role?: string | null }
        Relationships: []
      }
      analyses: {
        Row: {
          run_id: string
          stored_commit_sha: string | null
          stage: string
          stage_message: string
          commit_sha: string | null
          updated_at: string
          completed_at: string | null
          failed_stage: string | null
          error_message: string | null
          parse_metadata: Json | null
          created_at: string
          id: string
          is_seed: boolean
          organization_id: string
          project_id: string
          status: Database["public"]["Enums"]["analysis_status"]
        }
        Insert: {
          run_id?: string
          stored_commit_sha?: string | null
          stage?: string
          stage_message?: string
          commit_sha?: string | null
          updated_at?: string
          completed_at?: string | null
          failed_stage?: string | null
          error_message?: string | null
          parse_metadata?: Json | null
          created_at?: string
          id?: string
          is_seed?: boolean
          organization_id: string
          project_id: string
          status?: Database["public"]["Enums"]["analysis_status"]
        }
        Update: {
          run_id?: string
          stored_commit_sha?: string | null
          stage?: string
          stage_message?: string
          commit_sha?: string | null
          updated_at?: string
          completed_at?: string | null
          failed_stage?: string | null
          error_message?: string | null
          parse_metadata?: Json | null
          created_at?: string
          id?: string
          is_seed?: boolean
          organization_id?: string
          project_id?: string
          status?: Database["public"]["Enums"]["analysis_status"]
        }
        Relationships: [
          {
            foreignKeyName: "analyses_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "analyses_organization_id_project_id_fkey"
            columns: ["organization_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      edges: {
        Row: {
          kind: string | null
          analysis_id: string
          id: string
          organization_id: string
          source_file_id: string
          target_file_id: string
        }
        Insert: {
          kind?: string | null
          analysis_id: string
          id?: string
          organization_id: string
          source_file_id: string
          target_file_id: string
        }
        Update: {
          kind?: string | null
          analysis_id?: string
          id?: string
          organization_id?: string
          source_file_id?: string
          target_file_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "edges_organization_id_analysis_id_fkey"
            columns: ["organization_id", "analysis_id"]
            isOneToOne: false
            referencedRelation: "analyses"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "edges_organization_id_analysis_id_source_file_id_fkey"
            columns: ["organization_id", "analysis_id", "source_file_id"]
            isOneToOne: false
            referencedRelation: "files"
            referencedColumns: ["organization_id", "analysis_id", "id"]
          },
          {
            foreignKeyName: "edges_organization_id_analysis_id_target_file_id_fkey"
            columns: ["organization_id", "analysis_id", "target_file_id"]
            isOneToOne: false
            referencedRelation: "files"
            referencedColumns: ["organization_id", "analysis_id", "id"]
          },
          {
            foreignKeyName: "edges_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      explanations: {
        Row: {
          analysis_id: string
          content: string
          file_id: string
          id: string
          organization_id: string
        }
        Insert: {
          analysis_id: string
          content: string
          file_id: string
          id?: string
          organization_id: string
        }
        Update: {
          analysis_id?: string
          content?: string
          file_id?: string
          id?: string
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "explanations_organization_id_analysis_id_file_id_fkey"
            columns: ["organization_id", "analysis_id", "file_id"]
            isOneToOne: false
            referencedRelation: "files"
            referencedColumns: ["organization_id", "analysis_id", "id"]
          },
          {
            foreignKeyName: "explanations_organization_id_analysis_id_fkey"
            columns: ["organization_id", "analysis_id"]
            isOneToOne: false
            referencedRelation: "analyses"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "explanations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      file_roles: {
        Row: {
          analysis_id: string
          file_id: string
          id: string
          organization_id: string
          role: string
        }
        Insert: {
          analysis_id: string
          file_id: string
          id?: string
          organization_id: string
          role: string
        }
        Update: {
          analysis_id?: string
          file_id?: string
          id?: string
          organization_id?: string
          role?: string
        }
        Relationships: [
          {
            foreignKeyName: "file_roles_organization_id_analysis_id_file_id_fkey"
            columns: ["organization_id", "analysis_id", "file_id"]
            isOneToOne: true
            referencedRelation: "files"
            referencedColumns: ["organization_id", "analysis_id", "id"]
          },
          {
            foreignKeyName: "file_roles_organization_id_analysis_id_fkey"
            columns: ["organization_id", "analysis_id"]
            isOneToOne: false
            referencedRelation: "analyses"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "file_roles_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      files: {
        Row: {
          module: string | null
          language: string | null
          line_count: number | null
          content_hash: string | null
          fan_in: number | null
          fan_out: number | null
          analysis_id: string
          id: string
          organization_id: string
          path: string
        }
        Insert: {
          module?: string | null
          language?: string | null
          line_count?: number | null
          content_hash?: string | null
          fan_in?: number | null
          fan_out?: number | null
          analysis_id: string
          id?: string
          organization_id: string
          path: string
        }
        Update: {
          module?: string | null
          language?: string | null
          line_count?: number | null
          content_hash?: string | null
          fan_in?: number | null
          fan_out?: number | null
          analysis_id?: string
          id?: string
          organization_id?: string
          path?: string
        }
        Relationships: [
          {
            foreignKeyName: "files_organization_id_analysis_id_fkey"
            columns: ["organization_id", "analysis_id"]
            isOneToOne: false
            referencedRelation: "analyses"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "files_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      insights: {
        Row: {
          analysis_id: string
          content: string
          id: string
          organization_id: string
        }
        Insert: {
          analysis_id: string
          content: string
          id?: string
          organization_id: string
        }
        Update: {
          analysis_id?: string
          content?: string
          id?: string
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "insights_organization_id_analysis_id_fkey"
            columns: ["organization_id", "analysis_id"]
            isOneToOne: false
            referencedRelation: "analyses"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "insights_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          created_at: string
          id: string
        }
        Insert: {
          created_at?: string
          id: string
        }
        Update: {
          created_at?: string
          id?: string
        }
        Relationships: []
      }
      projects: {
        Row: {
          created_at: string
          id: string
          organization_id: string
          repository_url: string
        }
        Insert: {
          created_at?: string
          id?: string
          organization_id: string
          repository_url: string
        }
        Update: {
          created_at?: string
          id?: string
          organization_id?: string
          repository_url?: string
        }
        Relationships: [
          {
            foreignKeyName: "projects_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      routes: {
        Row: {
          analysis_id: string
          file_id: string
          id: string
          method: string
          organization_id: string
          path: string
        }
        Insert: {
          analysis_id: string
          file_id: string
          id?: string
          method: string
          organization_id: string
          path: string
        }
        Update: {
          analysis_id?: string
          file_id?: string
          id?: string
          method?: string
          organization_id?: string
          path?: string
        }
        Relationships: [
          {
            foreignKeyName: "routes_organization_id_analysis_id_file_id_fkey"
            columns: ["organization_id", "analysis_id", "file_id"]
            isOneToOne: false
            referencedRelation: "files"
            referencedColumns: ["organization_id", "analysis_id", "id"]
          },
          {
            foreignKeyName: "routes_organization_id_analysis_id_fkey"
            columns: ["organization_id", "analysis_id"]
            isOneToOne: false
            referencedRelation: "analyses"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "routes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      analysis_history: {
        Row: Pick<Database["public"]["Tables"]["analyses"]["Row"],
          "id" | "run_id" | "organization_id" | "status" | "stage" | "stage_message" |
          "updated_at" | "failed_stage" | "commit_sha" | "created_at"> & { repository_url: string }
        Relationships: []
      }
    }
    Functions: {
      read_explanation_roles: { Args: { p_analysis_id: string; p_model: string }; Returns: Json }
      save_explanation: {
        Args: { p_analysis_id: string; p_run_id: string; p_organization_id: string; p_model: string;
          p_cache_key: string; p_target_kind: string; p_target_path: string; p_content_hash: string;
          p_content: string; p_role: string | null }
        Returns: undefined
      }
      read_analysis_map: {
        Args: { p_analysis_id: string }
        Returns: Json
      }
      reserve_analysis: {
        Args: { p_organization_id: string; p_repository_url: string }
        Returns: Json
      }
      fail_analysis: {
        Args: { p_analysis_id: string; p_organization_id: string; p_run_id: string; p_stage: string; p_message: string }
        Returns: Json
      }
      preview_failed_analyses: {
        Args: { p_organization_id: string }
        Returns: Json
      }
      complete_analysis: {
        Args: { p_analysis_id: string; p_organization_id: string; p_run_id: string; p_result: Json }
        Returns: undefined
      }
      rerun_analysis: {
        Args: { p_analysis_id: string; p_organization_id: string; p_expected_run_id: string }
        Returns: Json
      }
    }
    Enums: {
      analysis_status: "queued" | "running" | "completed" | "failed"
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
      analysis_status: ["queued", "running", "completed", "failed"],
    },
  },
} as const
