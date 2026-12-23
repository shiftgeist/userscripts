#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = ["pyarrow"]
# ///
"""Archive Arena scores for models absent from each board's latest publish date.

Source: the full parquet files of lmarena-ai/leaderboard-dataset (CC-BY-4.0).
Run with: uv run models.dev/score-archive/build_archive.py
"""
import argparse
import json
import tempfile
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

import pyarrow.compute as pc
import pyarrow.parquet as pq

HERE = Path(__file__).resolve().parent
ARENA_BASE = 'https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset/resolve/main/'
ARENA_BOARDS = [
    'text', 'text_style_control', 'webdev', 'vision', 'vision_style_control',
    'text_to_image', 'image_edit', 'text_to_video', 'image_to_video', 'video_edit',
    'search', 'search_style_control', 'search_factuality', 'text_factuality',
    'document', 'document_style_control',
    'agent', 'agent_capability', 'agent_task_outcome', 'agent_task_outcome_explicit',
    'agent_tool_efficiency', 'agent_steerability', 'agent_praise_complaint',
    'agent_tool_hallucination', 'agent_bash_reliability', 'agent_bash_recovery_steps',
]
ARENA_COLUMNS = {
    'model_name': ['model_name'],
    'category': ['category'],
    'date': ['leaderboard_publish_date'],
    'score': ['score', 'rating', 'index_score'],
    'ci_lower': ['score_ci_lower', 'rating_lower', 'index_score_ci_lower'],
    'ci_upper': ['score_ci_upper', 'rating_upper', 'index_score_ci_upper'],
    'votes': ['observation_count', 'vote_count', 'session_count'],
    'rank': ['rank'],
}
ARENA_FIELDS = ['score', 'ci_lower', 'ci_upper', 'votes', 'rank']


def write_json(path, document):
    path.write_text(json.dumps(document, separators=(',', ':'), sort_keys=True, ensure_ascii=False) + '\n')


def download_arena(board, cache):
    path = cache / f'{board}.parquet'
    if not path.exists():
        urllib.request.urlretrieve(f'{ARENA_BASE}{board}/full-00000-of-00001.parquet', path)
    return path


def arena_table(path):
    names = set(pq.read_schema(path).names)
    columns = {alias: next(name for name in candidates if name in names) for alias, candidates in ARENA_COLUMNS.items()}
    table = pq.read_table(path, columns=list(columns.values()))
    return table.rename_columns(list(columns.keys()))


def round_score(field, value):
    return round(value, 2) if field in ('score', 'ci_lower', 'ci_upper') else value


def build_arena(cache):
    cache.mkdir(parents=True, exist_ok=True)
    boards = {}
    latest_dates = {}
    for board in ARENA_BOARDS:
        table = arena_table(download_arena(board, cache))
        overall = sorted(table.filter(pc.equal(table['category'], 'overall')).to_pylist(), key=lambda row: row['date'])
        latest_date = overall[-1]['date']
        latest_dates[board] = latest_date
        current = {row['model_name'] for row in overall if row['date'] == latest_date}
        archived = {}
        for row in overall:
            if row['model_name'] in current:
                continue
            scores = archived.setdefault(row['model_name'], {})
            for field in ARENA_FIELDS:
                if row[field] is not None:
                    scores[field] = round_score(field, row[field])
        archived = {model: scores for model, scores in archived.items() if scores}
        if archived:
            boards[board] = archived
    return boards, latest_dates


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--arena-cache', type=Path, default=Path(tempfile.gettempdir()) / 'arena-leaderboard-dataset')
    args = parser.parse_args()

    arena_boards, arena_latest = build_arena(args.arena_cache)
    arena = {
        'generated_at': datetime.now(timezone.utc).isoformat(timespec='seconds'),
        'name': 'Arena (LMArena)',
        'url': 'https://arena.ai/leaderboard',
        'dataset': 'lmarena-ai/leaderboard-dataset',
        'license': 'CC-BY-4.0',
        'license_url': 'https://creativecommons.org/licenses/by/4.0/',
        'attribution': 'Arena (lmarena-ai/leaderboard-dataset)',
        'category': 'overall',
        'latest_publish_date': arena_latest,
        'fields': ARENA_FIELDS,
        'boards': arena_boards,
    }
    write_json(HERE / 'arena.json', arena)


if __name__ == '__main__':
    main()
