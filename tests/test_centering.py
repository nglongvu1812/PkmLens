from dataclasses import replace
import json

import numpy as np
import pytest
from PIL import Image

from cardlens_ai.centering import DEFAULT_CENTERING_POLICY, measure, score_borders
from ml.evaluate_centering import sample


@pytest.mark.parametrize('seed', [1002, 1013, 1018])
def test_borders_are_relative_and_rotated_card_keeps_known_ratio(seed):
    image, corners, borders = sample(seed)
    value = measure(image, corners, ['detected']*4, [.98]*4)
    assert value['status'] == 'measured', value
    expected = score_borders(borders)
    assert value['left_pct'] == pytest.approx(expected['left_pct'], abs=2)
    assert value['top_pct'] == pytest.approx(expected['top_pct'], abs=2)
    assert value['physical_calibration'] is False and value['unit'] == 'relative_ratio'
    assert '_mm' not in json.dumps(value)
    assert len(value['guides']) == 4 and len(value['inner_quadrilateral']) == 4


@pytest.mark.parametrize('kind', ['borderless', 'decorative', 'occluded', 'tilted'])
def test_unreliable_borders_never_emit_a_score(kind):
    image, corners, _ = sample(123, kind)
    value = measure(image, corners, ['detected']*4, [.98]*4)
    assert value['status'] != 'measured'
    assert 'score_100' not in value


@pytest.mark.parametrize('source', ['interpolated', 'predicted', 'fallback_estimated'])
def test_estimated_corner_cannot_be_relabelled_with_high_confidence(source):
    image, corners, _ = sample(123)
    value = measure(image, corners, ['detected']*3+[source], [.99]*4)
    assert value['status'] == 'uncertain_corners' and value['confidence'] <= .45
    assert 'score_100' not in value


def test_low_confidence_invalid_geometry_and_missing_border_abstain():
    image, corners, _ = sample(123)
    assert measure(image, corners, ['detected']*4, [.4]*4)['status'] == 'uncertain_corners'
    assert measure(image, np.full((4,2), np.nan), ['detected']*4, [.9]*4)['status'] == 'uncertain_corners'
    assert measure(Image.new('RGB', image.size), corners, ['detected']*4, [.9]*4)['status'] == 'borderless_or_uncertain'
    with pytest.raises(ValueError):
        replace(DEFAULT_CENTERING_POLICY, min_confidence=float('nan'))


def test_balance_score_and_reference_bands():
    assert score_borders([20,20,20,20])['score_100'] == 100
    assert score_borders([45,55,40,60])['reference_grade'] == 9
    assert score_borders([35,65,30,70])['reference_grade'] == 7


def test_live_smoothing_needs_three_measurements_and_drops_stale_score():
    from cardlens_ai.live import TrackState
    image, corners, _ = sample(1013)
    value = measure(image,corners,['detected']*4,[.98]*4)
    state = TrackState(status='confirmed')
    state.update_centering(value)
    assert state.centering['status'] == 'measuring' and 'score_100' not in state.centering
    state.update_centering(value)
    state.update_centering(value)
    assert state.centering['status'] == 'measured'
    state.update_centering({'status':'too_tilted','confidence':0})
    assert 'score_100' not in state.centering and state.centering_samples == []
    state.reset()
    assert state.centering['status'] == 'waiting_confirmation'


def test_projection_moves_gauges_with_the_current_track_without_reusing_old_frame_coordinates():
    from cardlens_ai.centering import project_measurement
    image, corners, _ = sample(1013)
    value = measure(image,corners,['detected']*4,[.98]*4)
    moved = project_measurement(value,corners+[10,15],image.width,image.height)
    assert np.allclose(np.asarray(moved['guides'])-value['guides'],[.01,.015],atol=1e-6)


def test_defaults_match_frozen_synthetic_selection():
    from pathlib import Path
    from dataclasses import asdict
    selected = json.loads((Path(__file__).parents[1]/'reports/centering-thresholds.json').read_text())
    assert selected['passed'] and selected['policy'] == asdict(DEFAULT_CENTERING_POLICY)


def test_pose_tensor_slice_with_confidence_channel_is_supported():
    image, corners, _ = sample(1013)
    points = np.column_stack([corners,np.full(4,.99)]).astype('float32')
    assert not points[:,:2].flags.c_contiguous
    assert measure(image,points[:,:2],['detected']*4,points[:,2].tolist())['status'] == 'measured'


def test_verified_visible_edges_refine_small_pose_error():
    image, corners, borders = sample(1013)
    noisy = corners + np.float32([[5,-4],[-5,4],[4,5],[-4,-4]])
    value = measure(image,noisy,['detected']*4,[.99]*4)
    assert value['status'] == 'measured', value
    assert value['localization'] == 'pose_guided_visible_edges'
    assert value['outer_edge_support'] >= .95
    assert value['left_pct'] == pytest.approx(score_borders(borders)['left_pct'],abs=2)
