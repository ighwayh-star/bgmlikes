"""Small Windows companion: attach a launcher to the running CloudMusic window."""
from __future__ import annotations
import ctypes
import subprocess
import tkinter as tk
from pathlib import Path
from urllib.parse import urlencode
import win32con
import win32gui
import win32process

EDGE = Path(r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe')
SITE = 'https://bgmhiway.asia/japanese/lyrics'
ctypes.windll.user32.SetProcessDPIAware()


def find_player():
    import win32api
    found = []
    def collect(hwnd, _):
        if not win32gui.IsWindowVisible(hwnd) or win32gui.IsIconic(hwnd): return
        _, pid = win32process.GetWindowThreadProcessId(hwnd)
        try:
            handle = win32api.OpenProcess(win32con.PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
            path = win32process.GetModuleFileNameEx(handle, 0)
            handle.Close()
        except Exception: return
        if Path(path).name.lower() == 'cloudmusic.exe' and win32gui.GetWindowText(hwnd): found.append(hwnd)
    win32gui.EnumWindows(collect, None)
    return found[0] if found else None


class Companion:
    def __init__(self):
        self.root = tk.Tk()
        self.root.withdraw()
        self.root.overrideredirect(True)
        self.root.attributes('-topmost', True)
        self.button = tk.Button(self.root, text='🎵 歌词赏析', font=('Microsoft YaHei', 10), bg='#df477b', fg='white', activebackground='#bd3566', activeforeground='white', relief='flat', padx=10, pady=5, command=self.open_window)
        self.button.pack()
        self.player = None
        self.visible = False
        self.tick()

    def open_window(self):
        title = win32gui.GetWindowText(self.player) if self.player and win32gui.IsWindow(self.player) else ''
        # Match both title and artist; do not guess when the window title lacks both.
        parts = title.rsplit(' - ', 1)
        params = {'q': parts[0].strip(), 'artist': parts[1].strip(), 'auto': '1'} if len(parts) == 2 and all(part.strip() for part in parts) else {}
        url = SITE + ('?' + urlencode(params) if params else '')
        subprocess.Popen([str(EDGE), '--app=' + url], close_fds=True)

    def tick(self):
        self.player = find_player()
        foreground = win32gui.GetForegroundWindow()
        show = bool(self.player and foreground == self.player)
        if show:
            left, top, right, bottom = win32gui.GetWindowRect(self.player)
            if right-left > 280 and bottom-top > 180:
                self.root.geometry(f'+{max(left, right-180)}+{top+85}')
                if not self.visible:
                    self.root.deiconify()
                    hwnd = self.root.winfo_id()
                    hwnd = win32gui.GetParent(hwnd) or hwnd
                    style = win32gui.GetWindowLong(hwnd, win32con.GWL_EXSTYLE)
                    win32gui.SetWindowLong(hwnd, win32con.GWL_EXSTYLE, style | win32con.WS_EX_NOACTIVATE | win32con.WS_EX_TOOLWINDOW)
                    self.visible = True
            else: show = False
        if not show and self.visible:
            self.root.withdraw(); self.visible = False
        self.root.after(700, self.tick)

    def run(self): self.root.mainloop()


if __name__ == '__main__':
    Companion().run()
