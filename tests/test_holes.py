"""Vollständige Lochschnitte einschließlich Verbindung, Korrektur und G-Code."""
import copy
import math
from pathlib import Path
import unittest

from app import app
from cam import plan
from profiles import CamError, import_profile


def rectangle(x, y, width, height):
    return [[x,y], [x+width,y], [x+width,y+height], [x,y+height], [x,y]]


def job(profile=None, **changes):
    if profile is None:
        path = Path(__file__).resolve().parents[1] / 'examples' / 'profil_ring_200_100.svg'
        profile = import_profile(path.name, path.read_bytes())
    result = dict(xy=profile, uv=copy.deepcopy(profile), xy_x=-100, uv_x=-100, xy_y=30, uv_y=30,
                  width=400, height=300, span=600, block_width=300, block_height=260, block_span=400,
                  feed=100, power=30, burn_radius=.5, mode='outer', auto_access=True,
                  controller_confirmed=True, s_max=1000)
    result.update(changes)
    return result


class HoleTests(unittest.TestCase):
    def assert_retraced(self, result):
        segments = list(zip(result['sections'], result['sections'][1:]))
        for bridge in result['bridges']:
            a, b = bridge['path']
            self.assertIn((a,b), segments)
            self.assertIn((b,a), segments)

    def test_attached_ring_import_complete_cut_and_export(self):
        data = job()
        self.assertEqual(data['xy']['parents'], [None, 0])
        result = plan(data)
        self.assertEqual(result['contour_count'], 2)
        self.assertEqual(len(result['bridges']), 1)
        self.assert_retraced(result)
        self.assertTrue(result['program']['checked'])
        self.assertEqual(result['program']['source'], 'export')
        # Sämtliche Stützpunkte beider vollen Umläufe werden tatsächlich angefahren.
        for contour in result['route_contours']:
            for point in contour['path']:
                self.assertTrue(any(math.dist(point, actual) < 1e-7 for actual in result['sections']))
        self.assertEqual(result['sections'][1], result['sections'][-2])
        self.assertGreater(result['segments'], 300)
        self.assertLess(math.dist(*result['bridges'][0]['nominal'])/math.sqrt(2), 50.03)
        self.assertAlmostEqual(result['bridges'][0]['parent'], 0, places=6)
        # Schlitz und Rückweg bleiben wie alle Materialsätze heiß mit G1/F.
        hot = [move for move in result['program']['moves'] if move['phase'] == 'cut']
        self.assertTrue(all(move['command'] == 'G1' and move['heater_on'] for move in hot))

    def test_outer_and_hole_have_opposite_compensation(self):
        result = plan(job())
        for contour, radius in zip(result['route_contours'], (100.5, 49.5)):
            for point in contour['path']:
                self.assertAlmostEqual(math.hypot(point[0],point[1]-130), radius, delta=.04)
        uncompensated = plan(job(burn_radius=0))
        self.assertEqual(result['nominal'][1:-1], uncompensated['nominal'][1:-1])
        self.assert_retraced(uncompensated)

    def test_manual_connection_moves_both_ends_and_returns_on_same_slit(self):
        result = plan(job(bridges=[dict(xy_contour=1, uv_contour=1, parent=25, child=30)]))
        bridge = result['bridges'][0]
        self.assertTrue(bridge['manual'])
        self.assertEqual((bridge['parent'], bridge['child']), (25,30))
        self.assertGreater(bridge['path'][0][1], 230)
        self.assert_retraced(result)
        self.assertTrue(result['gcode'])

    def test_center_mode_ignores_radius_for_all_contours(self):
        result = plan(job(mode='center', burn_radius=2))
        for bridge in result['bridges']:
            self.assertEqual(bridge['path'], bridge['nominal'])
        self.assert_retraced(result)

    def test_multiple_holes_with_reordered_tapered_profile(self):
        xy = {'contours':[rectangle(0,0,180,180), rectangle(20,30,20,25), rectangle(130,100,20,25)]}
        uv = {'contours':[rectangle(0,0,150,150), rectangle(108,83,17,21), rectangle(17,25,17,21)]}
        result = plan(job(xy, uv=uv, xy_x=-90, uv_x=-75))
        self.assertEqual(result['contour_count'], 3)
        self.assertEqual({(b['xy_contour'],b['uv_contour']) for b in result['bridges']}, {(1,2),(2,1)})
        self.assert_retraced(result)
        self.assertTrue(result['gcode'])

    def test_nested_islands_alternate_correction_and_retrace(self):
        profile = {'contours':[rectangle(0,0,200,200), rectangle(30,30,140,140),
                                rectangle(60,60,80,80), rectangle(80,80,40,40)]}
        result = plan(job(profile))
        self.assertEqual(result['contour_count'], 4)
        for contour, expected in zip(result['route_contours'], (201,139,81,39)):
            points = contour['path']
            self.assertAlmostEqual(max(p[0] for p in points)-min(p[0] for p in points), expected)
        self.assert_retraced(result)

    def test_corner_start_stays_paired_after_offset_without_svg_metadata(self):
        xy = {'contours':[rectangle(0,0,100,70), rectangle(20,20,10,10)]}
        uv = {'contours':[rectangle(0,0,60,70), rectangle(20,20,10,10)]}
        result = plan(job(xy, uv=uv, xy_x=-50, uv_x=-30, xy_y=60, uv_y=60,
                          xy_start=100/340*100, xy_end=100/340*100,
                          uv_start=60/260*100, uv_end=60/260*100))
        self.assertLess(math.dist(result['route_contours'][0]['path'][0], [50.5,59.5,30.5,59.5]), 1e-7)
        self.assert_retraced(result)
        self.assertTrue(result['gcode'])

    def test_dxf_circle_and_hole_are_cut_together(self):
        import io
        import ezdxf
        doc = ezdxf.new()
        doc.units = 4  # mm
        for radius in (100,50):
            doc.modelspace().add_circle((100,100), radius)
        stream = io.StringIO()
        doc.write(stream)
        profile = import_profile('ring.dxf', stream.getvalue().encode())
        self.assertEqual(profile['parents'], [None,0])
        result = plan(job(profile))
        self.assertEqual(result['contour_count'], 2)
        self.assert_retraced(result)
        self.assertTrue(result['gcode'])

    def test_single_contour_opt_out_and_partial_cut(self):
        result = plan(job(include_holes=False, xy_end=50, uv_end=50))
        self.assertEqual(result['contour_count'], 1)
        self.assertFalse(result['bridges'])
        with self.assertRaisesRegex(CamError, 'vollständige Außenkonturen'):
            plan(job(xy_end=50, uv_end=50))

    def test_containment_ignores_winding_and_import_order(self):
        data = job()
        for side in ('xy','uv'):
            data[side]['contours'] = [list(reversed(points)) for points in reversed(data[side]['contours'])]
            data[side]['corners'].reverse()
            data[side+'_contour'] = 1
        result = plan(data)
        self.assertEqual(result['contour_count'], 2)
        self.assertEqual(result['bridges'][0]['xy_contour'], 0)
        self.assert_retraced(result)

    def test_unrelated_outer_contours_are_not_cut(self):
        profile = {'contours':[rectangle(0,0,100,100), rectangle(20,20,20,20), rectangle(150,0,30,30)]}
        result = plan(job(profile, xy_x=-100, uv_x=-100))
        self.assertEqual({c['xy_contour'] for c in result['route_contours']}, {0,1})

    def test_mismatched_hole_counts_are_rejected(self):
        data = job()
        data['uv']['contours'].pop()
        data['uv']['corners'].pop()
        with self.assertRaisesRegex(CamError, 'gleich viele Innenkonturen'):
            plan(data)

    def test_touching_and_overlapping_holes_are_rejected(self):
        for holes in ([rectangle(0,20,30,30)], [rectangle(20,20,30,30), rectangle(40,40,30,30)]):
            with self.subTest(holes=holes), self.assertRaisesRegex(CamError, 'berühren|überschneiden'):
                plan(job({'contours':[rectangle(0,0,100,100), *holes]}))

    def test_hole_can_not_leave_concave_parent_between_faces(self):
        outer = [[0,0],[100,0],[100,30],[30,30],[30,100],[0,100],[0,0]]
        xy = {'contours':[outer, rectangle(10,70,10,10)]}
        uv = {'contours':[outer, rectangle(70,10,10,10)]}
        with self.assertRaisesRegex(CamError, 'verlassen die Außenkontur'):
            plan(job(xy, uv=uv))

    def test_manual_slit_must_not_cross_another_hole(self):
        profile = {'contours':[rectangle(0,0,100,70), rectangle(20,20,10,10), rectangle(60,20,10,10)]}
        with self.assertRaisesRegex(CamError, 'Manuelle Lochverbindung'):
            plan(job(profile, bridges=[dict(xy_contour=2,uv_contour=2,parent=(3+45/70)*25,child=87.5)]))

    def test_small_automatic_hole_collapse_is_rejected(self):
        profile = {'contours':[rectangle(0,0,100,100), rectangle(20,20,1,1)]}
        with self.assertRaisesRegex(CamError, 'kollabieren'):
            plan(job(profile, burn_radius=1))

    def test_invalid_manual_bridge_payloads_are_rejected(self):
        for payload in (None, {}, [None], [dict(xy_contour=99,uv_contour=99,parent=0,child=0)],
                        [dict(xy_contour=1,uv_contour=1,parent=float('nan'),child=0)],
                        [dict(xy_contour=1,uv_contour=1,parent=-1,child=0)]):
            with self.subTest(payload=payload), self.assertRaises(CamError):
                plan(job(bridges=payload))

    def test_upload_to_api_detects_ring_and_exports_both_contours(self):
        import io
        data = job()
        svg = (Path(__file__).resolve().parents[1]/'examples'/'profil_ring_200_100.svg').read_bytes()
        with app.test_client() as client:
            response = client.post('/api/import', data={'file':(io.BytesIO(svg),'ring.svg')})
            self.assertEqual(response.status_code, 200)
            data['xy'] = data['uv'] = response.get_json()
            response = client.post('/api/plan', json=data)
            self.assertEqual(response.status_code, 200)
            result = response.get_json()
            self.assertEqual(result['contour_count'], 2)
            self.assert_retraced(result)
            self.assertTrue(result['gcode'])


if __name__ == '__main__':
    unittest.main()
