"""Data fix: posts columns holding the literal string "None" → NULL.

An early import path serialized Python None into frontmatter as the
string "None" (e.g. `subtitle: None`), which then round-tripped into
the DB as a real value. The admin/public UIs render optional fields
with a falsy check, so the literal "None" leaked onto the page as a
subtitle. The serializer has guarded `if p.subtitle:` for a while —
this migration only cleans the rows poisoned before that guard.
"""
from __future__ import annotations

from alembic import op


revision: str = "0021_fix_none_string_fields"
down_revision: str | None = "0020_site_icp_beian"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for col in ("subtitle", "summary", "tldr"):
        op.execute(f"UPDATE posts SET {col} = NULL WHERE {col} = 'None'")


def downgrade() -> None:
    # Data fix — nothing meaningful to restore.
    pass
