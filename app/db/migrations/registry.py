"""The ordered set of versioned schema migrations run at boot.

#232 (chapter_segments render-block redesign) owns entries 1+. Append a
``Migration(version=N, name=..., up=...)`` with the next unused version
number; never renumber or reorder an already-shipped entry (see
``design-docs/specs/data-model.md``).
"""
from app.db.migrations.runner import Migration
from app.db.migrations.steps.render_block_foundations import (
    migrate_001_render_block_foundations,
)
from app.db.migrations.steps.render_block_collapse import (
    migrate_002_render_block_collapse,
)
from app.db.migrations.steps.queue_nullable_ids import (
    migrate_003_queue_nullable_ids,
)
from app.db.migrations.steps.queue_force_rerender import (
    migrate_004_queue_force_rerender,
)
from app.db.migrations.steps.queue_kind import migrate_005_queue_kind
from app.db.migrations.steps.project_finishing_settings import (
    migrate_006_project_finishing_settings,
)

MIGRATIONS: list[Migration] = [
    Migration(
        version=1,
        name="segment_render_block_foundations",
        up=migrate_001_render_block_foundations,
    ),
    Migration(
        version=2,
        name="segment_render_block_collapse",
        up=migrate_002_render_block_collapse,
    ),
    Migration(
        version=3,
        name="processing_queue_nullable_ids",
        up=migrate_003_queue_nullable_ids,
    ),
    Migration(
        version=4,
        name="processing_queue_force_rerender",
        up=migrate_004_queue_force_rerender,
    ),
    Migration(
        version=5,
        name="processing_queue_kind",
        up=migrate_005_queue_kind,
    ),
    Migration(
        version=6,
        name="projects_finishing_settings",
        up=migrate_006_project_finishing_settings,
    ),
]
