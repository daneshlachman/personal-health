"""whoop step samples (steps over the day)

Revision ID: a3c5e7f9b151
Revises: d2f4a6c8e093
Create Date: 2026-12-16 12:00:00.000000

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = 'a3c5e7f9b151'
down_revision = 'd2f4a6c8e093'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'whoop_step_samples',
        sa.Column('id', sa.String(length=36), nullable=False),
        sa.Column('user_id', sa.String(length=36), nullable=False),
        sa.Column('date', sa.Date(), nullable=False),
        sa.Column('taken_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('steps', sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(['user_id'], ['users.id']),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_whoop_step_samples_user_date', 'whoop_step_samples', ['user_id', 'date'])


def downgrade():
    op.drop_index('ix_whoop_step_samples_user_date', table_name='whoop_step_samples')
    op.drop_table('whoop_step_samples')
