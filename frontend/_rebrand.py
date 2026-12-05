import os

def patch(path, pairs):
    src = open(path, encoding='utf-8').read()
    for old, new in pairs:
        assert old in src, f"NOT FOUND in {path}: {old[:60]!r}"
        src = src.replace(old, new)
    open(path, 'w', encoding='utf-8').write(src)
    print('patched', path)

base = r'C:\Users\hp\OneDrive\Documents\Desktop\Smart Laundry System\frontend'

# ---------- LoginPage: brand, hero, subtitle, signup hint ----------
patch(os.path.join(base, 'src', 'pages', 'LoginPage.jsx'), [
    ('alt="Online Laundry UKM logo"', 'alt="WasherQ Laundry logo"'),
    ('''            Online Laundry Universiti Kebangsaan Malaysia
          </Typography>''', '''            WasherQ Laundry
          </Typography>'''),
    ('''            Campus laundry room · real-time machine status
          </Typography>''', '''            Campus laundry room · real-time machine status
          </Typography>'''),
    ('''            Skip the queue,<br />not the laundry.''',
     '''            Keep your queue<br />without go to laundry.'''),
    ('Use your matric number or UKM email.',
     'Use your matric number or university email.'),
    ('Register with your UKM student details.',
     'Register with your university student details.'),
])

# ---------- AppLayout: header brand ----------
patch(os.path.join(base, 'src', 'components', 'AppLayout.jsx'), [
    ('alt="Online Laundry UKM logo"', 'alt="WasherQ Laundry logo"'),
    ('''              Online Laundry UKM
            </Typography>''', '''              WasherQ Laundry
            </Typography>'''),
    ('''              Universiti Kebangsaan Malaysia
            </Typography>''', '''              Campus laundry room · real-time machine status
            </Typography>'''),
])

# ---------- PwaPrompt ----------
patch(os.path.join(base, 'src', 'components', 'PwaPrompt.jsx'), [
    ('Install Online Laundry UKM on your phone for faster access.',
     'Install WasherQ Laundry on your phone for faster access.'),
])

# ---------- index.html ----------
patch(os.path.join(base, 'index.html'), [
    ('<meta name="apple-mobile-web-app-title" content="Laundry UKM" />',
     '<meta name="apple-mobile-web-app-title" content="WasherQ" />'),
    ('<title>Online Laundry UKM</title>', '<title>WasherQ Laundry</title>'),
])

# ---------- manifest ----------
patch(os.path.join(base, 'public', 'manifest.webmanifest'), [
    ('"name": "Online Laundry Universiti Kebangsaan Malaysia",',
     '"name": "WasherQ Laundry",'),
    ('"short_name": "Laundry UKM",', '"short_name": "WasherQ",'),
    ('"description": "Book campus washers and dryers, pay, and get alerts when your cycle ends.",',
     '"description": "Book campus washers and dryers, pay, and get alerts when your cycle ends.",'),
])

# ---------- service worker ----------
patch(os.path.join(base, 'public', 'sw.js'), [
    ('/* Online Laundry UKM — service worker.', '/* WasherQ Laundry — service worker.'),
    ("let data = { title: 'Laundry UKM' };", "let data = { title: 'WasherQ Laundry' };"),
    ("data.title || 'Laundry UKM'", "data.title || 'WasherQ Laundry'"),
])

# ---------- door poster ----------
patch(os.path.join(base, 'public', 'door-poster.html'), [
    ('<title>Laundry Room Door Poster — Online Laundry UKM</title>',
     '<title>Laundry Room Door Poster — WasherQ Laundry</title>'),
    ('alt="Online Laundry UKM logo"', 'alt="WasherQ Laundry logo"'),
    ('<h1>Online Laundry<br>Universiti Kebangsaan Malaysia</h1>',
     '<h1>WasherQ<br>Laundry</h1>'),
    ('<li>Register with your UKM email (first visit)</li>',
     '<li>Register with your university email (first visit)</li>'),
])

# ---------- theme comment ----------
patch(os.path.join(base, 'src', 'theme.js'), [
    (' * UKM-inspired palette: deep UKM blue primary on near-white surfaces,',
     ' * Brand palette: deep blue primary on near-white surfaces,'),
])
