import { apiClient } from "./http"

// ========== Auth API ==========

export const login = (username, password, signal) => {
    return apiClient.post('api/auth/login', { username, password }, { signal })
}

export const getCurrentUser = signal => {
    return apiClient.get('api/auth/me', { signal })
}

export const updateProfile = (data) => {
    return apiClient.put('api/auth/profile', data)
}

// ========== Playlist API ==========

export const getMyPlaylists = signal => {
    return apiClient.get('api/playlists', { signal })
}

export const createPlaylist = (name, cover) => {
    return apiClient.post('api/playlists', { name, cover })
}

export const deletePlaylist = (id) => {
    return apiClient.delete(`api/playlists/${id}`)
}

export const getPlaylist = (id, signal) => {
    return apiClient.get(`api/playlists/${id}`, { signal })
}

export const addSongToPlaylist = (playlistId, song) => {
    return apiClient.post(`api/playlists/${playlistId}/songs`, {
        song_id: song.id,
        song_name: song.name,
        artist: song.artist,
        album: song.album,
        cover: song.cover
    })
}

export const removeSongFromPlaylist = (playlistId, songId) => {
    return apiClient.delete(`api/playlists/${playlistId}/songs/${songId}`)
}

// ========== Export / import API ==========

export const exportPlaylists = ids => {
    return apiClient.post('api/export/selected', { ids }, { timeout: 60000 })
}

export const importPlaylists = (data) => {
    return apiClient.post('api/export', data, { timeout: 60000 })
}
