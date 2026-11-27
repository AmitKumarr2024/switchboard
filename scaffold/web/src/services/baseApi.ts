import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react';

export const baseApi = createApi({
  reducerPath: 'switchboardApi',
  baseQuery: fetchBaseQuery({
    baseUrl: '/',
    credentials: 'include',
    prepareHeaders(headers) {
      if (!headers.has('Accept')) headers.set('Accept', 'application/json');
      return headers;
    },
  }),
  tagTypes: ['Conversation', 'Message'],
  endpoints: () => ({}),
});
