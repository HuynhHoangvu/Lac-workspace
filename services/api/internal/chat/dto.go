package chat

import (
	"encoding/json"
	"time"
)

type ConversationDTO struct {
	ID            string     `json:"id"`
	Type          string     `json:"type"`
	Title         *string    `json:"title"`
	MemberIDs     []string   `json:"member_ids"`
	UnreadCount   int        `json:"unread_count"`
	LastMessageAt *time.Time `json:"last_message_at"`
	CreatedAt     time.Time  `json:"created_at"`
	CreatedBy     string     `json:"created_by"`
	Preview       string     `json:"last_message,omitempty"`
	PreviewBy     string     `json:"last_message_by,omitempty"`
}

func toConversationDTO(c Conversation) ConversationDTO {
	return ConversationDTO{
		ID: c.ID, Type: c.Type, Title: c.Title, MemberIDs: c.MemberIDs,
		LastMessageAt: c.LastMessageAt, CreatedAt: c.CreatedAt, CreatedBy: c.CreatedBy,
	}
}

func toConversationView(v ConversationView) ConversationDTO {
	d := toConversationDTO(v.Conversation)
	d.UnreadCount, d.Preview, d.PreviewBy = v.UnreadCount, v.Preview, v.PreviewBy
	return d
}

type ReactionDTO struct {
	Emoji  string `json:"emoji"`
	UserID string `json:"user_id"`
}

type MessageDTO struct {
	ID             string         `json:"id"`
	ConversationID string         `json:"conversation_id"`
	SenderID       string         `json:"sender_id"`
	ParentID       *string        `json:"parent_message_id,omitempty"`
	Type           string         `json:"type"`
	Content        string         `json:"content"`
	Metadata       map[string]any `json:"metadata,omitempty"`
	Attachments    []string       `json:"attachment_file_ids,omitempty"`
	Reactions      []ReactionDTO  `json:"reactions,omitempty"`
	EditedAt       *time.Time     `json:"edited_at,omitempty"`
	DeletedAt      *time.Time     `json:"deleted_at,omitempty"`
	CreatedAt      time.Time      `json:"created_at"`
}

func toMessageDTO(m Message) MessageDTO {
	var meta map[string]any
	if len(m.Metadata) > 0 {
		_ = json.Unmarshal(m.Metadata, &meta)
	}
	rs := make([]ReactionDTO, 0, len(m.Reactions))
	for _, r := range m.Reactions {
		rs = append(rs, ReactionDTO(r))
	}
	return MessageDTO{
		ID: m.ID, ConversationID: m.ConversationID, SenderID: m.SenderID,
		ParentID: m.ParentID, Type: m.Type, Content: m.Content, Metadata: meta,
		Attachments: m.Attachments, Reactions: rs,
		EditedAt: m.EditedAt, DeletedAt: m.DeletedAt, CreatedAt: m.CreatedAt,
	}
}
