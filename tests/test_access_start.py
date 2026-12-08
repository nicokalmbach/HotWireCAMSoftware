"""Kurze Anfahrt durch gemeinsame Startwahl, einschließlich Export und Handkorrektur."""
import math
import unittest

from shapely.geometry import LineString, Polygon

from cam import plan
from profiles import CamError, import_profile
from tests.test_cam import job, rectangle
from tests.test_holes import job as hole_job


def square_job(**changes):
    profile = import_profile('square.svg',
        b'<svg width="200mm" height="200mm" viewBox="0 0 200 200">'
        b'<rect width="200" height="200"/></svg>')
    data = job(xy=profile, uv=profile, xy_x=-100, uv_x=-100, xy_y=50, uv_y=50,
               width=500, height=400, span=700, block_width=300, block_height=300,
               block_span=300, auto_access=True, auto_start=True,
               controller_confirmed=True, s_max=1000)
    data.update(changes)
    return data


def distance(result):
    return sum(math.dist(a, b) for path in (result['approach'], result['heat_lead'], result['path'])
               if path for a, b in zip(path, path[1:]))


class AccessStartTests(unittest.TestCase):
    def test_centered_svg_square_enters_upper_right_and_retraces_exit(self):
        for radius in (0, .5):
            with self.subTest(radius=radius):
                fixed = plan(square_job(auto_start=False, burn_radius=radius))
                result = plan(square_job(burn_radius=radius))
                self.assertAlmostEqual(result['contour_phase'], .75)
                for side in (0, 2):
                    self.assertAlmostEqual(result['sections'][1][side], 100+radius, delta=.001)
                    self.assertAlmostEqual(result['sections'][1][side+1], 250+radius, delta=.001)
                    self.assertEqual(result['start'][side], 150)
                    self.assertAlmostEqual(result['heating_start'][side], 160)
                self.assertEqual(result['start'], result['end'])
                self.assertEqual(result['sections'][1], result['sections'][-2])
                self.assertEqual(len(result['approach']), 2)
                self.assertLess(distance(result), distance(fixed))
                self.assertTrue(result['program']['checked'])
                self.assertTrue(result['gcode'])
                self.assertEqual(result['segments'], 4)
                # Der gesamte Umlauf und seine Richtung bleiben erhalten.
                self.assertEqual(set(map(tuple, result['sections'][1:-1])),
                                 set(map(tuple, fixed['sections'][1:-1])))
                self.assertTrue(Polygon([p[:2] for p in result['sections'][1:-1]]).exterior.is_ccw)

    def test_fixed_start_and_older_api_requests_keep_imported_start(self):
        data = square_job(auto_start=False)
        fixed = plan(data)
        del data['auto_start']
        legacy = plan(data)
        self.assertEqual(fixed['sections'], legacy['sections'])
        self.assertLess(fixed['sections'][1][0], 0)
        self.assertIsNone(fixed['contour_phase'])

    def test_reversed_contours_keep_direction_and_choose_same_right_corner(self):
        result = plan(square_job(xy_reverse=True, uv_reverse=True))
        self.assertGreater(result['sections'][1][0], 100)
        self.assertAlmostEqual(result['sections'][1][1], 250.5, delta=.001)
        self.assertFalse(Polygon([p[:2] for p in result['sections'][1:-1]]).exterior.is_ccw)
        self.assertEqual(result['start'], result['end'])

    def test_unequal_rectangles_without_svg_metadata_keep_corner_pairs(self):
        def upper_start(width, height):
            points = rectangle(width, height)
            return {'contours': [[points[3], *points[:4]]]}
        result = plan(square_job(xy=upper_start(200, 200), uv=upper_start(100, 100),
                                 uv_x=-50, uv_y=100))
        corners = [[100.5,250.5,50.5,200.5], [-100.5,250.5,-50.5,200.5],
                   [-100.5,49.5,-50.5,99.5], [100.5,49.5,50.5,99.5]]
        self.assertEqual(result['sections'][1], corners[0])
        for corner in corners:
            self.assertIn(corner, result['sections'])
        self.assertTrue(result['program']['checked'])
        for step in range(21):
            mix = lambda p: [p[k]*(1-step/20)+p[k+2]*step/20 for k in (0, 1)]
            lead = LineString([mix(result['sections'][0]), mix(result['sections'][1])])
            self.assertFalse(lead.intersects(Polygon([mix(p) for p in corners]).buffer(-1e-7)))

    def test_manual_access_keeps_selected_start_including_phase_zero(self):
        for reverse in (False, True):
            # Rechts importierter Start liefert Phase 0; auch diese muss erhalten bleiben.
            data = square_job(xy_reverse=reverse, uv_reverse=reverse)
            if reverse:
                profile = {'contours': [[[200,200],[0,200],[0,0],[200,0],[200,200]]]}
                data.update(xy=profile, uv=profile)
            result = plan(data)
            if reverse:
                self.assertEqual(result['contour_phase'], 0)
            manual = dict(data, auto_access=False, access=True, contour_phase=result['contour_phase'])
            for name, point in (('entry',result['sections'][0]), ('exit',result['sections'][-1])):
                manual.update({name+'_'+axis: value for axis, value in zip('xyuv', point)})
            adjusted = plan(manual)
            self.assertEqual(adjusted['sections'], result['sections'])
            self.assertEqual(adjusted['gcode'], result['gcode'])
        with self.assertRaises(CamError):
            plan(dict(manual, contour_phase=float('nan')))

    def test_open_and_partial_cuts_keep_user_endpoints(self):
        for changes in (dict(xy_end=50,uv_end=50),
                        dict(xy={'contours': [[[0,0],[100,0],[100,70]]]},
                             uv={'contours': [[[0,0],[100,0],[100,70]]]}, mode='center')):
            with self.subTest(changes=changes):
                fixed = plan(square_job(auto_start=False, **changes))
                auto = plan(square_job(**changes))
                self.assertEqual(auto['sections'], fixed['sections'])
                self.assertIsNone(auto['contour_phase'])

    def test_heating_clearance_selects_top_or_preserves_blocked_draft(self):
        result = plan(square_job(width=310))
        self.assertEqual(result['start'][1], 300)
        self.assertEqual(result['heating_start'][1], 310)
        self.assertTrue(result['program']['checked'])
        blocked = plan(square_job(width=300, height=300))
        self.assertTrue(blocked['sections'])
        self.assertIsNone(blocked['program'])
        self.assertIsNone(blocked['gcode'])
        self.assertIn('10 mm Heizvorlauf', blocked['approach_error'])

    def test_holes_and_manual_bridges_keep_their_geometry_after_start_move(self):
        profile = {'contours': [
            [[0,200],[0,0],[200,0],[200,200],[0,200]],
            [[60,60],[140,60],[140,140],[60,140],[60,60]]]}
        data = hole_job(profile, width=500, height=400, block_height=300, xy_y=50, uv_y=50,
                        bridges=[dict(xy_contour=1,uv_contour=1,parent=90,child=75)])
        fixed = plan(data)
        result = plan(dict(data, auto_start=True))
        self.assertGreater(result['sections'][1][0], 100)
        self.assertEqual(result['bridges'], fixed['bridges'])
        self.assertEqual(result['contour_count'], 2)
        for contour in result['route_contours']:
            for point in contour['path']:
                self.assertTrue(any(math.dist(point, actual) < 1e-7 for actual in result['sections']))
        segments = list(zip(result['sections'], result['sections'][1:]))
        for bridge in result['bridges']:
            a, b = bridge['path']
            self.assertIn((a,b), segments)
            self.assertIn((b,a), segments)
        self.assertTrue(result['program']['checked'])


if __name__ == '__main__':
    unittest.main()
