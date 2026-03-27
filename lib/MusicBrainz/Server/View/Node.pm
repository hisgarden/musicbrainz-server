package MusicBrainz::Server::View::Node;

use strict;
use warnings;
use base 'MusicBrainz::Server::View::Base';
use DBDefs;
use Digest::MD5 qw( md5_hex );
use MusicBrainz::Server::Renderer qw( render_component );
use Readonly;

Readonly our $DOCTYPE => '<!DOCTYPE html>';
# SSR cache TTL in seconds (5 min for mirror, 0 to disable)
Readonly our $SSR_CACHE_TTL => $ENV{SSR_CACHE_TTL} // 300;

sub process {
    my $self = shift;
    my $c = $_[0];

    my $component_path = $c->stash->{component_path} // $c->req->path;
    my $component_props = $c->stash->{component_props} // {};

    $self->next::method(@_);

    my $response = render_component($c, $component_path, $component_props);
    my ($content_type, $status, $body);

    if (defined $response) {
        ($content_type, $status, $body) =
            @$response{qw(content_type status body)};

        if ($content_type eq 'text/html') {
            $body = $DOCTYPE . $body;
        }
    } else {
        $content_type = 'text/plain';
    }

    $c->res->content_type($content_type . '; charset=utf-8');
    $c->res->status($status) if defined $status;
    $c->res->body($body);

    # Store in page cache (HIT path is in Root::begin)
    my $cache_key = $c->stash->{page_cache_key};
    my $cache_ttl = $c->stash->{page_cache_ttl};
    if (defined $cache_key && $content_type eq 'text/html'
        && (!defined $status || $status == 200)) {
        eval {
            $c->model('MB')->context->store->set($cache_key, $body);
            $c->model('MB')->context->store->expire($cache_key, $cache_ttl);
        };
        $c->res->headers->push_header('X-Page-Cache' => 'MISS');
    }

    $self->_post_process($c);
}

1;

=head1 COPYRIGHT AND LICENSE

Copyright (C) 2015 MetaBrainz Foundation

This file is part of MusicBrainz, the open internet music database,
and is licensed under the GPL version 2, or (at your option) any
later version: http://www.gnu.org/licenses/gpl-2.0.txt

=cut
