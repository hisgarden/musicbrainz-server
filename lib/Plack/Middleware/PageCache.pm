package Plack::Middleware::PageCache;

# Full-page Redis cache for MusicBrainz Server.
#
# Caches entire HTTP responses for anonymous GET requests.
# On a mirror server, content changes only on replication (hourly),
# so even short TTLs give dramatic speedups for repeated page views.
#
# Usage in app.psgi:
#   enable 'PageCache',
#       store => $redis,   # Redis connection
#       ttl   => 300;      # Cache TTL in seconds (default: 5 min)

use strict;
use warnings;
use parent 'Plack::Middleware';
use Plack::Util::Accessor qw(store ttl);
use Digest::MD5 qw(md5_hex);

sub call {
    my ($self, $env) = @_;

    my $ttl = $self->ttl // 300;
    return $self->app->($env) unless $ttl > 0;

    # Only cache anonymous GET requests for HTML pages
    return $self->app->($env) unless $env->{REQUEST_METHOD} eq 'GET';

    # Skip if user has a session cookie (logged in)
    my $cookies = $env->{HTTP_COOKIE} // '';
    return $self->app->($env) if $cookies =~ /musicbrainz_server_session/;

    # Skip API and static resources
    my $path = $env->{PATH_INFO} // '';
    return $self->app->($env) if $path =~ m{^/(ws/|static/|favicon)};

    my $store = $self->store;
    return $self->app->($env) unless defined $store;

    # Build cache key from URL + Accept-Language
    my $lang = $env->{HTTP_ACCEPT_LANGUAGE} // 'en';
    my $uri = ($env->{REQUEST_URI} // $path);
    my $cache_key = 'pagecache:' . md5_hex("$lang:$uri");

    # Try cache
    my $cached = eval { $store->get($cache_key) };
    if (defined $cached && ref $cached eq 'ARRAY') {
        my ($status, $headers, $body) = @$cached;
        push @$headers, 'X-Page-Cache', 'HIT';
        return [$status, $headers, [$body]];
    }

    # Cache miss — run the app
    my $res = $self->app->($env);

    # Only cache 200 HTML responses
    return $res unless ref $res eq 'ARRAY';
    my ($status, $headers, $body_parts) = @$res;
    return $res unless $status == 200;

    # Check content type
    my $ct = Plack::Util::header_get($headers, 'Content-Type') // '';
    return $res unless $ct =~ /text\/html/;

    # Collect body
    my $body = '';
    Plack::Util::foreach($body_parts, sub { $body .= $_[0] });

    # Store in Redis
    eval {
        my @cache_headers = @$headers;
        push @cache_headers, 'X-Page-Cache', 'MISS';
        $store->set($cache_key, [$status, \@cache_headers, $body]);
        $store->expire($cache_key, $ttl);
    };

    return [$status, $headers, [$body]];
}

1;
