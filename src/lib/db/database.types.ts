export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never;
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      graphql: { Args: { extensions?: Json; operationName?: string; query?: string; variables?: Json }; Returns: Json };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
  public: {
    Tables: {
      comments: {
        Row: {
          anchor_node_id: string;
          body: string;
          created_at: string;
          id: string;
          owner_id: string;
          paper_id: string;
          parent_id: string | null;
          resolved_at: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          anchor_node_id: string;
          body: string;
          created_at?: string;
          id?: string;
          owner_id?: string;
          paper_id: string;
          parent_id?: string | null;
          resolved_at?: string | null;
          updated_at?: string;
        };
        Update: {
          anchor_node_id?: string;
          body?: string;
          created_at?: string;
          id?: string;
          owner_id?: string;
          paper_id?: string;
          parent_id?: string | null;
          resolved_at?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "comments_paper_id_owner_id_fkey";
            columns: ["paper_id", "owner_id"];
            isOneToOne: false;
            referencedRelation: "papers";
            referencedColumns: ["id", "owner_id"];
          },
          {
            foreignKeyName: "comments_parent_id_owner_id_fkey";
            columns: ["parent_id", "owner_id"];
            isOneToOne: false;
            referencedRelation: "comments";
            referencedColumns: ["id", "owner_id"];
          },
        ];
      };
      figure_types: {
        Row: {
          created_at: string;
          id: string;
          name: string;
          owner_id: string;
          position: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          name: string;
          owner_id?: string;
          position?: number;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          name?: string;
          owner_id?: string;
          position?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      figures: {
        Row: {
          caption: string;
          capture_rect: Json | null;
          created_at: string;
          figure_type_id: string | null;
          finding_id: string | null;
          height: number | null;
          id: string;
          image_path: string;
          interpretation: string;
          label: string | null;
          owner_id: string;
          paper_id: string;
          search_tsv: unknown;
          source: Database["public"]["Enums"]["figure_source"];
          source_page: number | null;
          title: string;
          updated_at: string;
          width: number | null;
        };
        ComputedFields: never;
        Insert: {
          caption?: string;
          capture_rect?: Json | null;
          created_at?: string;
          figure_type_id?: string | null;
          finding_id?: string | null;
          height?: number | null;
          id?: string;
          image_path: string;
          interpretation?: string;
          label?: string | null;
          owner_id?: string;
          paper_id: string;
          search_tsv?: never;
          source?: Database["public"]["Enums"]["figure_source"];
          source_page?: number | null;
          title?: string;
          updated_at?: string;
          width?: number | null;
        };
        Update: {
          caption?: string;
          capture_rect?: Json | null;
          created_at?: string;
          figure_type_id?: string | null;
          finding_id?: string | null;
          height?: number | null;
          id?: string;
          image_path?: string;
          interpretation?: string;
          label?: string | null;
          owner_id?: string;
          paper_id?: string;
          search_tsv?: never;
          source?: Database["public"]["Enums"]["figure_source"];
          source_page?: number | null;
          title?: string;
          updated_at?: string;
          width?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "figures_figure_type_id_owner_id_fkey";
            columns: ["figure_type_id", "owner_id"];
            isOneToOne: false;
            referencedRelation: "figure_types";
            referencedColumns: ["id", "owner_id"];
          },
          {
            foreignKeyName: "figures_finding_id_owner_id_fkey";
            columns: ["finding_id", "owner_id"];
            isOneToOne: false;
            referencedRelation: "findings";
            referencedColumns: ["id", "owner_id"];
          },
          {
            foreignKeyName: "figures_paper_id_owner_id_fkey";
            columns: ["paper_id", "owner_id"];
            isOneToOne: false;
            referencedRelation: "papers";
            referencedColumns: ["id", "owner_id"];
          },
        ];
      };
      findings: {
        Row: {
          created_at: string;
          id: string;
          label: string;
          node_id: string;
          owner_id: string;
          paper_id: string;
          position: number;
          summary: string;
          title: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          label: string;
          node_id: string;
          owner_id?: string;
          paper_id: string;
          position?: number;
          summary?: string;
          title?: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          label?: string;
          node_id?: string;
          owner_id?: string;
          paper_id?: string;
          position?: number;
          summary?: string;
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "findings_paper_id_owner_id_fkey";
            columns: ["paper_id", "owner_id"];
            isOneToOne: false;
            referencedRelation: "papers";
            referencedColumns: ["id", "owner_id"];
          },
        ];
      };
      highlights: {
        Row: {
          created_at: string;
          id: string;
          note: string;
          owner_id: string;
          page: number;
          paper_id: string;
          quote: string;
          rects: NonNullable<Json>;
          section_label: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          note?: string;
          owner_id?: string;
          page: number;
          paper_id: string;
          quote: string;
          rects?: NonNullable<Json>;
          section_label?: string | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          note?: string;
          owner_id?: string;
          page?: number;
          paper_id?: string;
          quote?: string;
          rects?: NonNullable<Json>;
          section_label?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "highlights_paper_id_owner_id_fkey";
            columns: ["paper_id", "owner_id"];
            isOneToOne: false;
            referencedRelation: "papers";
            referencedColumns: ["id", "owner_id"];
          },
        ];
      };
      note_versions: {
        Row: {
          created_at: string;
          doc: NonNullable<Json>;
          id: string;
          note_id: string;
          owner_id: string;
          reason: string;
          word_count: number | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          doc: NonNullable<Json>;
          id?: string;
          note_id: string;
          owner_id?: string;
          reason?: string;
          word_count?: number | null;
        };
        Update: {
          created_at?: string;
          doc?: NonNullable<Json>;
          id?: string;
          note_id?: string;
          owner_id?: string;
          reason?: string;
          word_count?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "note_versions_note_id_owner_id_fkey";
            columns: ["note_id", "owner_id"];
            isOneToOne: false;
            referencedRelation: "notes";
            referencedColumns: ["id", "owner_id"];
          },
        ];
      };
      notes: {
        Row: {
          created_at: string;
          doc: NonNullable<Json>;
          id: string;
          last_edited_at: string;
          owner_id: string;
          paper_id: string;
          plain_text: string;
          revision: number;
          search_tsv: unknown;
          sections_filled: NonNullable<Json>;
          updated_at: string;
          word_count: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          doc?: NonNullable<Json>;
          id?: string;
          last_edited_at?: string;
          owner_id?: string;
          paper_id: string;
          plain_text?: string;
          revision?: number;
          search_tsv?: never;
          sections_filled?: NonNullable<Json>;
          updated_at?: string;
          word_count?: number;
        };
        Update: {
          created_at?: string;
          doc?: NonNullable<Json>;
          id?: string;
          last_edited_at?: string;
          owner_id?: string;
          paper_id?: string;
          plain_text?: string;
          revision?: number;
          search_tsv?: never;
          sections_filled?: NonNullable<Json>;
          updated_at?: string;
          word_count?: number;
        };
        Relationships: [
          {
            foreignKeyName: "notes_paper_id_owner_id_fkey";
            columns: ["paper_id", "owner_id"];
            isOneToOne: false;
            referencedRelation: "papers";
            referencedColumns: ["id", "owner_id"];
          },
        ];
      };
      paper_pages: {
        Row: {
          headings: NonNullable<Json>;
          owner_id: string;
          page: number;
          paper_id: string;
          text: string;
        };
        ComputedFields: never;
        Insert: {
          headings?: NonNullable<Json>;
          owner_id?: string;
          page: number;
          paper_id: string;
          text?: string;
        };
        Update: {
          headings?: NonNullable<Json>;
          owner_id?: string;
          page?: number;
          paper_id?: string;
          text?: string;
        };
        Relationships: [
          {
            foreignKeyName: "paper_pages_paper_id_owner_id_fkey";
            columns: ["paper_id", "owner_id"];
            isOneToOne: false;
            referencedRelation: "papers";
            referencedColumns: ["id", "owner_id"];
          },
        ];
      };
      paper_tags: {
        Row: {
          created_at: string;
          owner_id: string;
          paper_id: string;
          tag_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          owner_id?: string;
          paper_id: string;
          tag_id: string;
        };
        Update: {
          created_at?: string;
          owner_id?: string;
          paper_id?: string;
          tag_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "paper_tags_paper_id_owner_id_fkey";
            columns: ["paper_id", "owner_id"];
            isOneToOne: false;
            referencedRelation: "papers";
            referencedColumns: ["id", "owner_id"];
          },
          {
            foreignKeyName: "paper_tags_tag_id_owner_id_fkey";
            columns: ["tag_id", "owner_id"];
            isOneToOne: false;
            referencedRelation: "tags";
            referencedColumns: ["id", "owner_id"];
          },
        ];
      };
      papers: {
        Row: {
          arxiv_id: string | null;
          authors: NonNullable<Json>;
          cover_figure_id: string | null;
          created_at: string;
          doi: string | null;
          id: string;
          issue: string | null;
          journal: string | null;
          modified_at: string;
          my_research: boolean;
          owner_id: string;
          pages: string | null;
          pdf_added_at: string | null;
          pdf_filename: string | null;
          pdf_page_count: number | null;
          pdf_path: string | null;
          pdf_size_bytes: number | null;
          pdf_source: string | null;
          pdf_text_status: string | null;
          pmid: string | null;
          published_on: string | null;
          published_precision: Database["public"]["Enums"]["date_precision"];
          recommended: boolean;
          search_tsv: unknown;
          source_url: string | null;
          starred: boolean;
          status: Database["public"]["Enums"]["paper_status"];
          title: string;
          updated_at: string;
          volume: string | null;
        };
        ComputedFields: never;
        Insert: {
          arxiv_id?: string | null;
          authors?: NonNullable<Json>;
          cover_figure_id?: string | null;
          created_at?: string;
          doi?: string | null;
          id?: string;
          issue?: string | null;
          journal?: string | null;
          modified_at?: string;
          my_research?: boolean;
          owner_id?: string;
          pages?: string | null;
          pdf_added_at?: string | null;
          pdf_filename?: string | null;
          pdf_page_count?: number | null;
          pdf_path?: string | null;
          pdf_size_bytes?: number | null;
          pdf_source?: string | null;
          pdf_text_status?: string | null;
          pmid?: string | null;
          published_on?: string | null;
          published_precision?: Database["public"]["Enums"]["date_precision"];
          recommended?: boolean;
          search_tsv?: never;
          source_url?: string | null;
          starred?: boolean;
          status?: Database["public"]["Enums"]["paper_status"];
          title: string;
          updated_at?: string;
          volume?: string | null;
        };
        Update: {
          arxiv_id?: string | null;
          authors?: NonNullable<Json>;
          cover_figure_id?: string | null;
          created_at?: string;
          doi?: string | null;
          id?: string;
          issue?: string | null;
          journal?: string | null;
          modified_at?: string;
          my_research?: boolean;
          owner_id?: string;
          pages?: string | null;
          pdf_added_at?: string | null;
          pdf_filename?: string | null;
          pdf_page_count?: number | null;
          pdf_path?: string | null;
          pdf_size_bytes?: number | null;
          pdf_source?: string | null;
          pdf_text_status?: string | null;
          pmid?: string | null;
          published_on?: string | null;
          published_precision?: Database["public"]["Enums"]["date_precision"];
          recommended?: boolean;
          search_tsv?: never;
          source_url?: string | null;
          starred?: boolean;
          status?: Database["public"]["Enums"]["paper_status"];
          title?: string;
          updated_at?: string;
          volume?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "papers_cover_figure_fkey";
            columns: ["cover_figure_id", "owner_id"];
            isOneToOne: false;
            referencedRelation: "figures";
            referencedColumns: ["id", "owner_id"];
          },
          {
            foreignKeyName: "papers_cover_figure_paper_fkey";
            columns: ["cover_figure_id", "id"];
            isOneToOne: false;
            referencedRelation: "figures";
            referencedColumns: ["id", "paper_id"];
          },
        ];
      };
      profiles: {
        Row: {
          appearance: Database["public"]["Enums"]["appearance"];
          created_at: string;
          display_name: string;
          id: string;
          notes_font: Database["public"]["Enums"]["notes_font"];
          template: NonNullable<Json>;
          text_size: Database["public"]["Enums"]["text_size"];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          appearance?: Database["public"]["Enums"]["appearance"];
          created_at?: string;
          display_name?: string;
          id: string;
          notes_font?: Database["public"]["Enums"]["notes_font"];
          template?: NonNullable<Json>;
          text_size?: Database["public"]["Enums"]["text_size"];
          updated_at?: string;
        };
        Update: {
          appearance?: Database["public"]["Enums"]["appearance"];
          created_at?: string;
          display_name?: string;
          id?: string;
          notes_font?: Database["public"]["Enums"]["notes_font"];
          template?: NonNullable<Json>;
          text_size?: Database["public"]["Enums"]["text_size"];
          updated_at?: string;
        };
        Relationships: [];
      };
      share_links: {
        Row: {
          created_at: string;
          id: string;
          owner_id: string;
          paper_id: string;
          revoked_at: string | null;
          token: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          owner_id?: string;
          paper_id: string;
          revoked_at?: string | null;
          token?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          owner_id?: string;
          paper_id?: string;
          revoked_at?: string | null;
          token?: string;
        };
        Relationships: [
          {
            foreignKeyName: "share_links_paper_id_owner_id_fkey";
            columns: ["paper_id", "owner_id"];
            isOneToOne: false;
            referencedRelation: "papers";
            referencedColumns: ["id", "owner_id"];
          },
        ];
      };
      tag_types: {
        Row: {
          color: Database["public"]["Enums"]["tag_color"];
          created_at: string;
          id: string;
          name: string;
          owner_id: string;
          position: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          color?: Database["public"]["Enums"]["tag_color"];
          created_at?: string;
          id?: string;
          name: string;
          owner_id?: string;
          position?: number;
          updated_at?: string;
        };
        Update: {
          color?: Database["public"]["Enums"]["tag_color"];
          created_at?: string;
          id?: string;
          name?: string;
          owner_id?: string;
          position?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      tags: {
        Row: {
          created_at: string;
          id: string;
          name: string;
          owner_id: string;
          type_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          name: string;
          owner_id?: string;
          type_id: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          name?: string;
          owner_id?: string;
          type_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "tags_type_id_owner_id_fkey";
            columns: ["type_id", "owner_id"];
            isOneToOne: false;
            referencedRelation: "tag_types";
            referencedColumns: ["id", "owner_id"];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      attach_pdf: {
        Args: {
          p_filename: string;
          p_page_count: number;
          p_pages: Json;
          p_paper_id: string;
          p_path: string;
          p_size_bytes: number;
          p_source: string;
          p_text_status: string;
        };
        Returns: string;
      };
      delete_tag_type: { Args: { move_to?: string; tag_type_id: string }; Returns: undefined };
      detach_pdf: { Args: { p_paper_id: string }; Returns: string };
      discard_new_note: { Args: { p_expected_revision: number; p_paper_id: string }; Returns: undefined };
      ensure_tag: { Args: { tag_name: string; tag_type_id: string }; Returns: string };
      reorder_figure_types: { Args: { p_ids: string[] }; Returns: undefined };
      save_note: {
        Args: {
          p_doc: Json;
          p_expected_revision: number;
          p_findings: Json;
          p_paper_id: string;
          p_plain_text: string;
          p_previous_doc?: Json;
          p_previous_word_count?: number;
          p_sections_filled: Json;
          p_snapshot?: string;
          p_snapshot_previous?: string;
          p_word_count: number;
        };
        Returns: {
          new_revision: number;
          saved_at: string;
          snapshot_taken: boolean;
        }[];
      };
      search_paper_text: {
        Args: { p_paper_id: string; p_query: string };
        Returns: {
          page: number;
          text: string;
        }[];
      };
      search_papers: {
        Args: { q: string };
        Returns: {
          paper_id: string;
          rank: number;
        }[];
      };
      starter_figure_types: {
        Args: Record<PropertyKey, never>;
        Returns: {
          type_name: string;
          type_position: number;
        }[];
      };
    };
    Enums: {
      appearance: "light" | "dark" | "system";
      date_precision: "year" | "month" | "day";
      figure_source: "main" | "supplement";
      notes_font: "plex_sans" | "times" | "atkinson" | "jetbrains_mono" | "system";
      paper_status: "draft" | "in_progress" | "complete";
      tag_color: "gray" | "blue" | "amber" | "violet" | "teal";
      text_size: "small" | "default" | "large";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    keyof (DefaultSchema["Tables"] & DefaultSchema["Views"]) | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      appearance: ["light", "dark", "system"],
      date_precision: ["year", "month", "day"],
      figure_source: ["main", "supplement"],
      notes_font: ["plex_sans", "times", "atkinson", "jetbrains_mono", "system"],
      paper_status: ["draft", "in_progress", "complete"],
      tag_color: ["gray", "blue", "amber", "violet", "teal"],
      text_size: ["small", "default", "large"],
    },
  },
} as const;
